import type { PlaygroundEvent } from './types.ts';

/**
 * Splits a text buffer into complete SSE events. The last element is the
 * unfinished remainder, which the caller keeps until more bytes arrive.
 */
export function splitSseBlocks(buffer: string): { events: PlaygroundEvent[]; rest: string } {
	const blocks = buffer.split('\n\n');
	const rest = blocks.pop() ?? '';
	const events: PlaygroundEvent[] = [];
	for (const block of blocks) {
		const event = parsePlaygroundEvent(block);
		if (event) events.push(event);
	}
	return { events, rest };
}

/** One playground event from an SSE block, or null for anything else. */
export function parsePlaygroundEvent(block: string): PlaygroundEvent | null {
	const data = block
		.split('\n')
		.filter((line) => line.startsWith('data:'))
		.map((line) => line.slice(5).trimStart())
		.join('\n');
	if (!data) return null;
	try {
		const parsed = JSON.parse(data) as Partial<PlaygroundEvent> & { type?: unknown };
		if (parsed.type === 'delta' && typeof (parsed as { text?: unknown }).text === 'string') {
			return parsed as PlaygroundEvent;
		}
		if (parsed.type === 'done' || parsed.type === 'error') return parsed as PlaygroundEvent;
		return null;
	} catch {
		return null;
	}
}
