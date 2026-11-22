import { splitSseBlocks } from './sse.ts';
import type { PlaygroundMessage, ReplyStats } from './types.ts';

export const PLAYGROUND_ENDPOINT = '/app/playground/chat';

export interface ThreadMessage {
	id: number;
	role: 'user' | 'assistant';
	content: string;
	model?: string;
	stats?: ReplyStats;
	/** the reply was cut short by Stop; whatever arrived is kept */
	stopped?: boolean;
	error?: string;
	streaming?: boolean;
}

let nextId = 0;

async function failureMessage(res: Response): Promise<string> {
	try {
		const body = (await res.json()) as { message?: unknown };
		if (typeof body.message === 'string' && body.message) return body.message;
	} catch {
		// not JSON
	}
	return `The request failed (${res.status})`;
}

/**
 * One conversation with one model at a time: the messages, and the stream of the
 * reply in flight. The chat and each compare column own one of these, so a Stop
 * or a Clear in one never touches another.
 */
export class Thread {
	messages = $state<ThreadMessage[]>([]);
	busy = $state(false);
	#controller: AbortController | null = null;

	/** The assistant reply that came last, for comparing across threads. */
	lastReply = $derived(this.messages.findLast((m) => m.role === 'assistant'));

	async send(opts: { model: string; prompt: string; system: string }): Promise<void> {
		if (this.busy) return;
		const history: PlaygroundMessage[] = this.messages
			.filter((m) => !m.error && m.content)
			.map((m) => ({ role: m.role, content: m.content }));
		const system = opts.system.trim();
		const messages: PlaygroundMessage[] = [
			...(system ? [{ role: 'system' as const, content: system }] : []),
			...history,
			{ role: 'user', content: opts.prompt }
		];

		this.messages.push({ id: ++nextId, role: 'user', content: opts.prompt });
		this.messages.push({
			id: ++nextId,
			role: 'assistant',
			content: '',
			model: opts.model,
			streaming: true
		});
		const reply = this.messages.at(-1)!;

		const controller = new AbortController();
		this.#controller = controller;
		this.busy = true;
		try {
			const res = await fetch(PLAYGROUND_ENDPOINT, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ model: opts.model, messages }),
				signal: controller.signal
			});
			if (!res.ok || !res.body) {
				reply.error = await failureMessage(res);
				return;
			}
			await this.#read(res.body, reply);
		} catch {
			if (controller.signal.aborted) reply.stopped = true;
			else reply.error ??= 'The connection was lost before the reply finished';
		} finally {
			reply.streaming = false;
			this.busy = false;
			this.#controller = null;
		}
	}

	async #read(body: ReadableStream<Uint8Array>, reply: ThreadMessage): Promise<void> {
		const reader = body.getReader();
		const decoder = new TextDecoder();
		let rest = '';
		for (;;) {
			const { done, value } = await reader.read();
			rest += done ? decoder.decode() : decoder.decode(value, { stream: true });
			const parsed = splitSseBlocks(done ? `${rest}\n\n` : rest);
			rest = parsed.rest;
			for (const event of parsed.events) {
				if (event.type === 'delta') {
					reply.content += event.text;
				} else if (event.type === 'done') {
					reply.stats = {
						inputTokens: event.usage?.input ?? null,
						outputTokens: event.usage?.output ?? null,
						costUsd: event.costUsd,
						ttftMs: event.ttftMs,
						totalMs: event.totalMs
					};
				} else {
					reply.error = event.message;
				}
			}
			if (done) return;
		}
	}

	stop(): void {
		this.#controller?.abort();
	}

	clear(): void {
		this.stop();
		this.messages = [];
	}
}
