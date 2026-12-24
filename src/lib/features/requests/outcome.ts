/**
 * How a logged request ended, in words. The gateway logs three states: "ok", "deny" when
 * uprox said no, and "error" for everything else, including its own 400, 404, 502 and 503.
 */
import type { Status } from '#lib/components/data/status-mark.svelte';
import type { RequestEntry } from './types';

type Ended = Pick<RequestEntry, 'status' | 'statusCode'>;

export function statusMark(entry: Ended): { status: Status; label: string } {
	if (entry.status === 'ok') return { status: 'normal', label: 'OK' };
	if (entry.status === 'deny') return { status: 'attention', label: `Refused ${entry.statusCode}` };
	return { status: 'alarm', label: `Failed ${entry.statusCode}` };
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

	const provider = entry.provider ?? 'the provider';
	if (detail === PROVIDER_ERROR) {
		return plain(
			`The provider answered with ${code}`,
			`The message of ${provider} went to the client. uprox does not store it.`
		);
	}
	if (code === CLIENT_CLOSED) {
		return plain(
			'The client closed the request',
			'It disconnected before the answer was complete.'
		);
	}
	if (code === 400) {
		return plain(
			'The request could not be served',
			'The answer to the client names the field. Change it, or use a model whose provider supports it.'
		);
	}
	if (code === 404 && !connectionId) {
		return { ...plain('No connection serves this model', null), offer: 'models' };
	}
	if (code === 502) {
		return { ...plain('The provider could not be reached', null), offer: 'test' };
	}
	if (code === 503) return spendNotRecorded;
	return connectionId
		? plain(`The provider answered with ${code}`, `The message above comes from ${provider}.`)
		: plain(`The request failed with ${code}`, 'The request failed inside uprox.');
}

const spendNotRecorded = plain(
	'uprox could not record the spend',
	'Budgeted requests wait until the database accepts writes again.'
);

function refused(code: number): Explanation {
	switch (code) {
		case 402:
			return { ...plain('A budget is used up', null), rules: 'budget' };
		case 403:
			return {
				...plain('This token may not make this request', 'The request must pass every list.'),
				rules: 'access'
			};
		case 429:
			return {
				...plain(
					'Too many requests per minute',
					'The client can retry after the time in the Retry-After header.'
				),
				rules: 'rate'
			};
		case 503:
			return spendNotRecorded;
		default:
			return plain(`uprox refused the request with ${code}`, null);
	}
}
