import type { AttentionItem } from '#lib/features/overview/types.ts';

/**
 * The Overview's "Needs attention" list: the items computed from the current
 * state, plus the warn and danger events the user received, deduplicated by the
 * link they open. A computed item wins, since it reflects the state right now.
 * Danger sorts first; within a level the order is kept.
 */
export function mergeAttention(
	computed: readonly AttentionItem[],
	events: readonly AttentionItem[]
): AttentionItem[] {
	const seen = new Set(computed.map((item) => item.href));
	const merged = [...computed, ...events.filter((item) => !seen.has(item.href))];
	return merged.sort((a, b) => Number(b.level === 'danger') - Number(a.level === 'danger'));
}
