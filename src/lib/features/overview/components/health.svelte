<script lang="ts">
	import type { HealthTile } from '#lib/features/overview/types.ts';
	import { formatCount, formatDuration, formatPct } from '#lib/format.ts';
	import TileHead from './tile-head.svelte';
	import Activity from '@lucide/svelte/icons/activity';

	let { health, class: className = '' }: { health: HealthTile; class?: string } = $props();

	const peak = $derived(Math.max(0, ...health.dailyRequests));
	const lastIndex = $derived(health.dailyRequests.length - 1);

	// A day with traffic keeps a visible sliver even when it is far below the peak.
	function barHeight(n: number): number {
		if (peak <= 0 || n <= 0) return 0;
		return Math.max(6, (n / peak) * 100);
	}
</script>

<article class="flex h-full min-w-0 flex-col gap-4 tile p-5 {className}">
	<TileHead title="Requests & health" icon={Activity} meta="last 14 days" />

	<div>
		<p class="font-display text-4xl display-type tabular-nums">{formatCount(health.requests)}</p>
		<p class="text-sm text-muted-foreground">requests</p>
	</div>

	<div
		class="flex h-16 items-end gap-1.5"
		role="img"
		aria-label="Requests per day over the last 14 days"
	>
		{#each health.dailyRequests as n, i (i)}
			<span
				class="flex-1 rounded-sm {i === lastIndex ? 'bg-brand-strong' : 'bg-muted-foreground/25'}"
				style="height: {barHeight(n)}%"
				title="{formatCount(n)} requests"
			></span>
		{/each}
	</div>

	<dl class="mt-auto grid grid-cols-2 gap-4 border-t pt-4">
		<div>
			<dt class="text-xs text-muted-foreground">Success</dt>
			<dd class="mt-0.5 flex items-center gap-2 text-lg font-semibold tabular-nums">
				<span class="size-2 rounded-full bg-success"></span>
				{health.successRate === null ? '—' : formatPct(health.successRate)}
			</dd>
		</div>
		<div>
			<dt class="text-xs text-muted-foreground">p95 latency</dt>
			<dd class="mt-0.5 text-lg font-semibold tabular-nums">
				{formatDuration(health.p95LatencyMs)}
			</dd>
		</div>
	</dl>
</article>
