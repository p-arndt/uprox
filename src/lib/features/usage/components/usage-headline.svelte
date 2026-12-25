<script lang="ts">
	import Sparkline from '#lib/components/data/sparkline.svelte';
	import { headlineFigures } from '#lib/features/usage/headline.ts';
	import { formatMetric, type UsageMetric } from '#lib/features/usage/metric.ts';
	import type { UsageSeriesPoint, UsageTotals } from '#lib/features/usage/types.ts';
	import UsageChange from './usage-change.svelte';

	// Every figure has the same place for its value, what it is made of and its change, so the row
	// is read like a table. The first three also choose what the chart shows.
	let {
		totals,
		prevTotals,
		trend,
		comparison,
		comparedWith,
		period,
		metric,
		metrics,
		onMetric,
		point
	}: {
		totals: UsageTotals;
		/** previous window; null while it streams in or when it failed */
		prevTotals: UsageTotals | null;
		/** the window over time, all groups together */
		trend: UsageSeriesPoint[];
		comparison: 'pending' | 'ready' | 'failed';
		/** the previous window's exact dates */
		comparedWith: string;
		/** the chosen range in words */
		period: string;
		metric: UsageMetric;
		/** what the chart can show with the present grouping */
		metrics: readonly UsageMetric[];
		onMetric: (metric: UsageMetric) => void;
		/** the point in time that is pointed at in the chart */
		point: { label: string; values: Record<UsageMetric, number> } | null;
	} = $props();

	/** "Last 30 days" is compared with "the 30 days before"; other ranges name their dates. */
	const before = $derived(period.replace(/^Last (?=\d)/, 'the '));
	const baseline = $derived(before === period ? comparedWith : `${before} before`);
	/** Said once above the figures instead of under each of them. */
	const nothingBefore = $derived(prevTotals?.requests === 0);
	const versus = $derived(
		comparison === 'failed'
			? 'no comparison available'
			: nothingBefore
				? `no requests in ${baseline} to compare with`
				: `compared with ${baseline}`
	);
	const figures = $derived(headlineFigures(totals, prevTotals));
	const trends = $derived<Record<UsageMetric, number[]>>({
		cost: trend.map((p) => p.costUsd),
		requests: trend.map((p) => p.requests),
		tokens: trend.map((p) => p.inputTokens + p.outputTokens)
	});

	const CELL =
		'relative flex min-w-0 flex-col border-l pr-3 pl-(--inset) [--inset:1rem] pb-4 text-left @max-[44rem]/figures:nth-[2n+1]:border-l-0 @max-[44rem]/figures:nth-[2n+1]:[--inset:0rem] @min-[44rem]/figures:@max-[59rem]/figures:nth-[3n+1]:border-l-0 @min-[44rem]/figures:@max-[59rem]/figures:nth-[3n+1]:[--inset:0rem] @min-[59rem]/figures:first:border-l-0 @min-[59rem]/figures:first:[--inset:0rem]';
</script>

<div class="@container/figures">
	<!-- One line of fixed height, so that nothing below moves while pointing at the chart. -->
	<p class="flex h-7 items-center gap-2.5 text-base">
		<span class="shrink-0 font-medium">{point?.label ?? period}</span>
		{#if !point}
			<span class="truncate text-muted-foreground max-sm:hidden" title={comparedWith}>
				{versus}
			</span>
		{/if}
	</p>
	<div
		role="group"
		aria-label="Figures"
		class="mt-5 grid grid-cols-2 gap-y-6 @min-[44rem]/figures:grid-cols-3 @min-[59rem]/figures:grid-cols-6"
	>
		{#each figures as figure (figure.label)}
			{const key = $derived(figure.metric)}
			{const active = $derived(key === metric)}
			{const pointed = $derived(
				point && key && metrics.includes(key) ? formatMetric(point.values[key], key) : null
			)}
			{#snippet content()}
				<span class="truncate font-medium {active ? '' : 'text-muted-foreground'}">
					{figure.label}
				</span>
				<span class="mt-1 flex items-center justify-between gap-3">
					<!-- The value of the window keeps its room, so that the trend stays put. -->
					<span class="grid text-2xl font-semibold tracking-tight tabular-nums">
						<span class="invisible col-start-1 row-start-1" aria-hidden="true">{figure.value}</span>
						<span class="col-start-1 row-start-1">{pointed ?? figure.value}</span>
					</span>
					{#if key}
						<Sparkline values={trends[key]} class="h-6 w-0 max-w-20 min-w-0 flex-1" />
					{/if}
				</span>
				<!-- Both lines describe the whole window, not the point in time. -->
				<span class="mt-1 text-xs text-muted-foreground {point && key ? 'invisible' : ''}">
					<span class="block min-h-4 truncate">{figure.note}</span>
					<span class="mt-0.5 block min-h-4">
						{#if comparison !== 'failed' && !nothingBefore && figure.change !== undefined}
							<UsageChange change={figure.change} />
						{/if}
					</span>
				</span>
			{/snippet}
			{#if key}
				<button
					type="button"
					aria-pressed={active}
					disabled={!metrics.includes(key)}
					onclick={() => onMetric(key)}
					class="group {CELL}"
				>
					{@render content()}
					<span
						class="absolute right-3 bottom-0 left-(--inset) h-0.5 rounded-full transition-colors {active
							? 'bg-foreground'
							: 'group-enabled:group-hover:bg-edge'}"
						aria-hidden="true"
					></span>
				</button>
			{:else}
				<div class={CELL} title={figure.hint}>{@render content()}</div>
			{/if}
		{/each}
	</div>
</div>
