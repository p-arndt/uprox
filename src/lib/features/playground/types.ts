/** Shared between the playground endpoint and the client; no server imports here. */

export type PlaygroundRole = 'system' | 'user' | 'assistant';

export interface PlaygroundMessage {
	role: PlaygroundRole;
	content: string;
}

export interface PlaygroundModelOption {
	model: string;
	providerLabel: string;
	/** null for a self-hosted model no price row covers */
	inputPerMtok: number | null;
	outputPerMtok: number | null;
}

/** The figures a finished reply reports. Null where the upstream gave none. */
export interface ReplyStats {
	inputTokens: number | null;
	outputTokens: number | null;
	costUsd: number | null;
	/** server-side time from request to the first text delta */
	ttftMs: number | null;
	/** server-side time from request to the end of the reply */
	totalMs: number;
}

/** One line of the playground's own event stream (`data: {...}` per event). */
export type PlaygroundEvent =
	| { type: 'delta'; text: string }
	| {
			type: 'done';
			usage: { input: number | null; output: number | null } | null;
			costUsd: number | null;
			ttftMs: number | null;
			totalMs: number;
	  }
	| { type: 'error'; message: string };
