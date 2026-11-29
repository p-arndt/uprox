/**
 * The Playground runs chat through the gateway pipeline as the caller's own
 * sandbox, so its requests are audited, costed and budgeted like any other
 * sandbox traffic. It never sends HTTP to the gateway and holds no usable
 * secret: its internal token is hash-only and is resolved by row id.
 */
import type { RequestEvent } from '@sveltejs/kit';
import { error } from '@sveltejs/kit';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { machineToken } from '#lib/server/db/schema.ts';
import { audit } from '#lib/server/audit.ts';
import { ensureSandbox } from '#lib/server/sandbox.ts';
import {
	INTERNAL_TOKEN_SCOPE,
	issueToken,
	resolveTokenById,
	type ResolvedToken
} from '#lib/server/tokens.ts';
import { loadModelCatalog } from '#lib/server/models.ts';
import { authHeaders, PROVIDERS, resolveBaseUrl } from '#lib/server/providers.ts';
import { providerSecret } from '#lib/server/db/schema.ts';
import { decrypt } from '#lib/server/crypto.ts';
import { estimateCost } from '#lib/server/pricing.ts';
import { proxyToProvider } from '#lib/server/gateway/pipeline.ts';
import { openAiUsageExtractor } from '#lib/server/gateway/record-usage.ts';
import type { NormalizedUsage } from '#lib/server/usage.ts';
import { visibilityOf, type Actor } from '#lib/permissions.ts';
import { evaluateTemplate } from '#lib/server/template.ts';
import type {
	PlaygroundEvent,
	PlaygroundMessage,
	PlaygroundModelOption
} from '#lib/features/playground/types.ts';

export const PLAYGROUND_TOKEN_NAME = 'Playground (internal)';

/** Caps keep one request from becoming an arbitrarily large upstream payload. */
const MAX_MESSAGES = 80;
const MAX_CONTENT_CHARS = 32_000;
const MAX_MODEL_CHARS = 200;

/** Models the chat surface cannot drive: embeddings, speech, images, moderation. */
const NON_CHAT_MODEL = /embed|whisper|tts|dall-e|image|moderation|transcri|realtime|rerank/i;

/**
 * The caller's internal Playground token inside their sandbox, created on first
 * use. The plaintext is generated and dropped on the spot, so only the hash is
 * stored. Concurrent first calls may each insert one; either row works, so no
 * lock is needed.
 */
export async function playgroundToken(userId: string): Promise<ResolvedToken> {
	const sandbox = await ensureSandbox(userId);
	const [existing] = await db
		.select({ id: machineToken.id })
		.from(machineToken)
		.where(
			and(
				eq(machineToken.environmentId, sandbox.environmentId),
				sql`${machineToken.scopes} @> ARRAY[${INTERNAL_TOKEN_SCOPE}]::text[]`,
				isNull(machineToken.revokedAt)
			)
		)
		.orderBy(asc(machineToken.createdAt))
		.limit(1);

	let tokenId = existing?.id;
	if (!tokenId) {
		const issued = issueToken();
		const [created] = await db
			.insert(machineToken)
			.values({
				projectId: sandbox.projectId,
				environmentId: sandbox.environmentId,
				name: PLAYGROUND_TOKEN_NAME,
				display: issued.display,
				hashedToken: issued.hashedToken,
				// "chat" is what the pipeline checks; the marker only hides the row
				scopes: ['chat', INTERNAL_TOKEN_SCOPE],
				createdByUserId: userId
			})
			.returning({ id: machineToken.id });
		if (!created) throw new Error('Playground token insert returned no row');
		tokenId = created.id;
		await audit({
			action: 'token.create',
			status: 'ok',
			projectId: sandbox.projectId,
			environmentId: sandbox.environmentId,
			tokenId,
			detail: PLAYGROUND_TOKEN_NAME
		});
	}

	const token = await resolveTokenById(tokenId);
	if (!token) throw new Error('Playground token did not resolve');
	return token;
}

/**
 * Self-hosted endpoints serve whatever the operator pulled (Ollama tags, a vLLM
 * deployment), so no price row names their models; the list comes from the
 * endpoint itself.
 */
const LIVE_LISTED_PROVIDERS = new Set(['ollama', 'custom']);
const LIVE_LIST_TIMEOUT_MS = 3_000;

/** The chat models a self-hosted endpoint reports. An unreachable endpoint lists nothing. */
async function liveListedModels(): Promise<{ model: string; providerId: string }[]> {
	const secrets = await db.select().from(providerSecret);
	const lists = await Promise.all(
		secrets
			.filter((s) => LIVE_LISTED_PROVIDERS.has(s.provider))
			.map(async (secret) => {
				const def = PROVIDERS[secret.provider];
				const base = def && resolveBaseUrl(def, secret.baseUrl);
				if (!def || !base) return [];
				try {
					const res = await fetch(`${base}/models`, {
						headers: authHeaders(def, decrypt(secret.encryptedSecret)),
						signal: AbortSignal.timeout(LIVE_LIST_TIMEOUT_MS)
					});
					if (!res.ok) return [];
					const body = (await res.json()) as { data?: { id?: unknown }[] };
					return (body.data ?? [])
						.map((m) => m.id)
						.filter((id): id is string => typeof id === 'string' && id.length > 0)
						.map((model) => ({ model, providerId: def.id }));
				} catch {
					return [];
				}
			})
	);
	return lists.flat();
}

/**
 * Models the caller may chat with here: priced models with a configured provider
 * key, plus what self-hosted endpoints report, each on a provider that implements
 * chat and not refused by the sandbox's allowlists. Traffic counts are not read.
 */
export async function playgroundModels(actor: Actor): Promise<PlaygroundModelOption[]> {
	const [token, catalog, live] = await Promise.all([
		playgroundToken(actor.userId),
		loadModelCatalog(visibilityOf(actor)),
		liveListedModels()
	]);
	const chattable = (providerId: string, model: string) => {
		if (NON_CHAT_MODEL.test(model)) return false;
		if (!PROVIDERS[providerId]?.capabilities.includes('chat')) return false;
		return evaluateTemplate(token, { provider: providerId, model, scope: 'chat' }).allow;
	};

	const priced: PlaygroundModelOption[] = catalog.models
		.filter((m) => m.hasKey && m.providerId && chattable(m.providerId, m.model))
		.map((m) => ({
			model: m.model,
			providerLabel: PROVIDERS[m.providerId ?? '']?.label ?? m.providerId ?? 'Other',
			inputPerMtok: m.inputPerMtok,
			outputPerMtok: m.outputPerMtok
		}));
	const seen = new Set(priced.map((m) => m.model.toLowerCase()));
	const unpriced: PlaygroundModelOption[] = [];
	for (const m of live) {
		const key = m.model.toLowerCase();
		if (seen.has(key) || !chattable(m.providerId, m.model)) continue;
		seen.add(key);
		unpriced.push({
			model: m.model,
			providerLabel: PROVIDERS[m.providerId]?.label ?? m.providerId,
			inputPerMtok: null,
			outputPerMtok: null
		});
	}
	return [...priced, ...unpriced];
}

export interface PlaygroundTurn {
	model: string;
	messages: PlaygroundMessage[];
}

/** Validates the chat request body. Throws 400 with the first problem found. */
export function parsePlaygroundTurn(body: unknown): PlaygroundTurn {
	if (!body || typeof body !== 'object') error(400, 'Request body must be a JSON object');
	const { model, messages } = body as Record<string, unknown>;
	if (typeof model !== 'string' || !model.trim() || model.length > MAX_MODEL_CHARS) {
		error(400, 'Choose a model');
	}
	if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) {
		error(400, 'Send between 1 and 80 messages');
	}
	const parsed: PlaygroundMessage[] = messages.map((m) => {
		const { role, content } = (m ?? {}) as Record<string, unknown>;
		if (role !== 'system' && role !== 'user' && role !== 'assistant') error(400, 'Unknown role');
		if (typeof content !== 'string' || content.length > MAX_CONTENT_CHARS) {
			error(400, 'Message content must be text under 32000 characters');
		}
		return { role, content };
	});
	return { model: model.trim(), messages: parsed };
}

/** The message of a gateway error envelope, or a generic line when there is none. */
function gatewayMessage(text: string): string {
	try {
		const parsed = JSON.parse(text) as { error?: { message?: unknown } };
		const message = parsed.error?.message;
		if (typeof message === 'string' && message) return message;
	} catch {
		// not JSON: fall through to the generic line
	}
	return 'The gateway could not complete this request';
}

/** The estimated USD cost of one reply, from the same price table the pipeline bills with. */
async function costOf(model: string, usage: NormalizedUsage | null): Promise<number | null> {
	if (!usage) return null;
	try {
		const { costUsd } = await estimateCost(
			model,
			usage.input ?? undefined,
			usage.output ?? undefined,
			usage.cacheRead ?? 0,
			usage.cacheWrite ?? 0
		);
		return costUsd;
	} catch {
		return null;
	}
}

/**
 * Runs one streamed chat completion through the gateway pipeline as the given
 * token, and re-emits it as the playground's own event stream. The pipeline
 * records the request (usage, cost, audit) on its side; this only reads the same
 * SSE to time the first token and report the usage the reply was billed for.
 */
export async function streamPlaygroundReply(
	event: RequestEvent,
	token: ResolvedToken,
	turn: PlaygroundTurn
): Promise<Response> {
	const started = Date.now();
	const upstream = await proxyToProvider(event, {
		auth: { token, ip: event.getClientAddress() },
		scope: 'chat',
		model: turn.model,
		path: '/chat/completions',
		body: { model: turn.model, messages: turn.messages, stream: true },
		stream: true,
		wantsUsageChunk: true
	});

	if (
		!upstream.ok ||
		!upstream.body ||
		!upstream.headers.get('content-type')?.includes('text/event-stream')
	) {
		const text = await upstream.text();
		return Response.json(
			{ message: gatewayMessage(text) },
			{ status: upstream.ok ? 502 : upstream.status }
		);
	}

	const reader = upstream.body.getReader();
	const decoder = new TextDecoder();
	const encoder = new TextEncoder();
	let buffer = '';
	let ttftMs: number | null = null;
	let usage: NormalizedUsage | null = null;

	const emit = (
		controller: ReadableStreamDefaultController<Uint8Array>,
		payload: PlaygroundEvent
	) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));

	// Returns false once the upstream says it is done.
	const handleLine = (line: string, controller: ReadableStreamDefaultController<Uint8Array>) => {
		if (!line.startsWith('data:')) return true;
		const data = line.slice(5).trim();
		if (data === '[DONE]') return false;
		let chunk: unknown;
		try {
			chunk = JSON.parse(data);
		} catch {
			return true;
		}
		if (!chunk || typeof chunk !== 'object') return true;
		const obj = chunk as Record<string, unknown>;
		const choices = Array.isArray(obj.choices) ? obj.choices : [];
		const delta = (choices[0] as { delta?: { content?: unknown } } | undefined)?.delta;
		if (typeof delta?.content === 'string' && delta.content) {
			ttftMs ??= Date.now() - started;
			emit(controller, { type: 'delta', text: delta.content });
		}
		usage = openAiUsageExtractor(obj) ?? usage;
		return true;
	};

	const stream = new ReadableStream<Uint8Array>({
		async pull(controller) {
			try {
				const { done, value } = await reader.read();
				buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
				const lines = buffer.split('\n');
				buffer = done ? '' : (lines.pop() ?? '');
				let upstreamDone = done;
				for (const line of lines) {
					if (!handleLine(line.replace(/\r$/, ''), controller)) {
						upstreamDone = true;
						break;
					}
				}
				if (!upstreamDone) return;
				emit(controller, {
					type: 'done',
					usage: usage ? { input: usage.input, output: usage.output } : null,
					costUsd: await costOf(turn.model, usage),
					ttftMs,
					totalMs: Date.now() - started
				});
				await reader.cancel().catch(() => {});
				controller.close();
			} catch (err) {
				// the client may already be gone, in which case there is nobody to tell
				try {
					emit(controller, {
						type: 'error',
						message: err instanceof Error ? err.message : 'The reply was interrupted'
					});
					controller.close();
				} catch {
					// already closed by a cancel
				}
			}
		},
		cancel(reason) {
			return reader.cancel(reason);
		}
	});

	return new Response(stream, {
		headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' }
	});
}
