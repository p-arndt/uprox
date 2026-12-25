/**
 * How a logged request ended, in words. The gateway logs three states: "ok", "deny" when
 * uprox said no, and "error" for everything else, including its own 400, 404, 502 and 503.
 */
import { m } from '#lib/paraglide/messages.js';
import type { Status } from '#lib/components/data/status-mark.svelte';
import type { RequestEntry } from './types';

type Ended = Pick<RequestEntry, 'status' | 'statusCode'>;

export function statusMark(entry: Ended): { status: Status; label: string } {
	if (entry.status === 'ok') return { status: 'normal', label: m.requests_status_ok() };
	if (entry.status === 'deny') {
		return { status: 'attention', label: m.requests_status_refused({ code: entry.statusCode }) };
	}
	return { status: 'alarm', label: m.requests_status_failed({ code: entry.statusCode }) };
}

/** What a cost cell shows. "none" is a request that used nothing that could be priced. */
export function costKind(
	entry: Pick<RequestEntry, 'costUsd' | 'savedUsd' | 'inputTokens' | 'outputTokens'>
): 'cached' | 'priced' | 'unpriced' | 'none' {
	if (entry.savedUsd !== null) return 'cached';
	if (entry.costUsd !== null) return 'priced';
	return entry.inputTokens !== null || entry.outputTokens !== null ? 'unpriced' : 'none';
}

/** The model the request ended up with, when that differs from what the client asked for. */
export function resolvedModel(
	entry: Pick<RequestEntry, 'model' | 'requestedModel'>
): string | null {
	return entry.model && entry.requestedModel && entry.model !== entry.requestedModel
		? entry.model
		: null;
}

/** Which of the current rules explain a refusal. */
export type RuleKind = 'budget' | 'access' | 'rate';

export interface Explanation {
	title: string;
	hint: string | null;
	rules: RuleKind | null;
	/** the next step the page can offer */
	offer: 'models' | 'test' | null;
}

/** What the gateway logs when the provider answered with an error; it stores no message. */
const PROVIDER_ERROR = 'provider error';
const CLIENT_CLOSED = 499;

const plain = (title: string, hint: string | null): Explanation => ({
	title,
	hint,
	rules: null,
	offer: null
});

/** Null for a request that went through. */
export function explain(
	entry: Ended & Pick<RequestEntry, 'connectionId' | 'provider' | 'detail'>
): Explanation | null {
	const { status, statusCode: code, connectionId, detail } = entry;
	if (status === 'ok') return null;
	if (status === 'deny') return refused(code);

	const provider = entry.provider;
	if (detail === PROVIDER_ERROR) {
		return plain(
			m.request_provider_answered({ code }),
			provider
				? m.request_provider_error_hint({ provider })
				: m.request_provider_error_hint_unnamed()
		);
	}
	if (code === CLIENT_CLOSED) {
		return plain(m.request_client_closed(), m.request_client_closed_hint());
	}
	if (code === 400) {
		return plain(m.request_bad_request(), m.request_bad_request_hint());
	}
	if (code === 404 && !connectionId) {
		return { ...plain(m.request_no_connection(), null), offer: 'models' };
	}
	if (code === 502) {
		return { ...plain(m.request_provider_unreachable(), null), offer: 'test' };
	}
	if (code === 503) return spendNotRecorded();
	if (connectionId) {
		return plain(
			m.request_provider_answered({ code }),
			provider
				? m.request_provider_message_hint({ provider })
				: m.request_provider_message_hint_unnamed()
		);
	}
	return plain(m.request_failed_with({ code }), m.request_failed_inside());
}

function spendNotRecorded(): Explanation {
	return plain(m.request_spend_not_recorded(), m.request_spend_not_recorded_hint());
}

function refused(code: number): Explanation {
	switch (code) {
		case 402:
			return { ...plain(m.request_budget_used_up(), null), rules: 'budget' };
		case 403:
			return {
				...plain(m.request_access_refused(), m.request_access_refused_hint()),
				rules: 'access'
			};
		case 429:
			return {
				...plain(m.request_rate_limited(), m.request_rate_limited_hint()),
				rules: 'rate'
			};
		case 503:
			return spendNotRecorded();
		default:
			return plain(m.request_refused_with({ code }), null);
	}
}
