<script lang="ts">
	import { formatCount, formatDuration, formatUsd } from '#lib/format.ts';
	import type { ReplyStats } from '../types.ts';

	let { stats }: { stats: ReplyStats } = $props();
</script>

<p class="flex flex-wrap gap-x-3 gap-y-1 mono-data text-[11px] text-muted-foreground">
	<span>{formatCount(stats.inputTokens)} in</span>
	<span>{formatCount(stats.outputTokens)} out</span>
	<span class="text-foreground"
		>{stats.costUsd === null ? 'no cost' : formatUsd(stats.costUsd)}</span
	>
	<span>first token {formatDuration(stats.ttftMs)}</span>
	<span>total {formatDuration(stats.totalMs)}</span>
</p>
