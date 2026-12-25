<script lang="ts">
	import TrendBars from '#lib/components/data/trend-bars.svelte';
	import { headlineFigures } from '#lib/features/usage/headline.ts';
	import type { UsageMetric } from '#lib/features/usage/metric.ts';
	import type { UsageTotals, UsageTrendPoint } from '#lib/features/usage/types.ts';
	import UsageChange from './usage-change.svelte';

	// Every figure has the same place for its value, what it is made of and its change, so the row
	// is read like a table, and its course over time. Pointing at the chart turns all of them into
	// those of that point. The first three also choose what the chart shows.
	let {
		totals,
		prevTotals,
		comparison,
		comparedWith,
		period,
		dates,
		metric,
		metrics,
		onMetric,
		trend,
		point
	}: {
		totals: UsageTotals;
		/** previous window; null while it streams in or when it failed */
		prevTotals: UsageTotals | null;
		comparison: 'pending' | 'ready' | 'failed';
		/** the previous window's exact dates */
		comparedWith: string;
		/** the chosen range in words */
		period: string;
		/** the days it covers, where its name does not say */
		dates: string | null;
		metric: UsageMetric;
		/** what the chart can show with the present grouping */
		metrics: readonly UsageMetric[];
		onMetric: (metric: UsageMetric) => void;
		/** the figures of every point in the chart; empty while they stream in */
		trend: UsageTrendPoint[];
		/** the point in time that is pointed at in the chart, as an index of `trend` */
		point: { label: string; index: number } | null;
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
	const courses = $derived(trend.map((at) => headlineFigures(at, null)));
	const shown = $derived((point && courses[point.index]) ?? figures);

	/** Only the cents step back; the decimals of "1.2M" are part of the number. */
	const partsOf = (value: string) => (value.startsWith('$') ? value.split('.') : [value]);

	const CELL =
		'relative flex min-w-0 flex-col border-l pr-3 pl-(--inset) [--inset:1rem] text-left @max-[44rem]/figures:nth-[2n+1]:border-l-0 @max-[44rem]/figures:nth-[2n+1]:[--inset:0rem] @min-[44rem]/figures:@max-[59rem]/figures:nth-[3n+1]:border-l-0 @min-[44rem]/figures:@max-[59rem]/figures:nth-[3n+1]:[--inset:0rem] @min-[59rem]/figures:first:border-l-0 @min-[59rem]/figures:first:[--inset:0rem]';
</script>

<div class="@container/figures">
	<!-- Of fixed height, one line or two on a phone, so that nothing below moves while pointing at the chart. -->
	<p
		class="flex h-7 items-center gap-x-2.5 text-base @max-[44rem]/figures:h-13 @max-[44rem]/figures:flex-col @max-[44rem]/figures:items-start"
	>
		<span class="shrink-0 font-medium">{point?.label ?? period}</span>
		{#if !point}
			<span class="max-w-full truncate text-muted-foreground" title={comparedWith}>
				{dates ? `${dates}, ${versus}` : versus}
			</span>
		{/if}
	</p>
	<div
		role="group"
		aria-label="Figures"
		class="mt-5 grid grid-cols-2 gap-y-6 @min-[44rem]/figures:grid-cols-3 @min-[59rem]/figures:grid-cols-6"
	>
		{#each figures as figure, i (figure.label)}
			{const key = $derived(figure.metric)}
			{const active = $derived(key === metric)}
			{const now = $derived(shown[i] ?? figure)}
			{const [units, cents] = $derived(partsOf(now.value))}
			{#snippet content()}
				<span
					class="truncate font-medium {active
						? ''
						: 'text-muted-foreground group-enabled:group-hover:text-foreground'}"
				>
					{figure.label}
				</span>
				<span
					class="mt-1 text-2xl font-semibold tabular-nums @min-[72rem]/figures:text-3xl @min-[72rem]/figures:tracking-tight"
				>
					{units}{#if cents}<span class="text-muted-foreground">.{cents}</span>{/if}
				</span>
				<span class="mt-1 text-xs text-muted-foreground">
					<span class="block min-h-4 truncate">{now.note}</span>
					<!-- The change belongs to the whole window, not to a point in time. -->
					<span class="mt-0.5 block min-h-4 {point ? 'invisible' : ''}">
						{#if comparison !== 'failed' && !nothingBefore && figure.change !== undefined}
							<UsageChange change={figure.change} />
						{/if}
					</span>
				</span>
				<span class="mt-3 mr-0 block h-10">
					{#if courses.length > 1}
						<TrendBars
							values={courses.map((at) => at[i]?.amount ?? null)}
							active={point?.index}
							class="size-full transition-colors {active
								? 'text-primary'
								: 'text-edge/60 group-enabled:group-hover:text-edge'}"
						/>
					{/if}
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
					<!-- Only the figures that switch the chart stand on a line that can be chosen. -->
					<span
						class="mt-1 h-0.5 rounded-full transition-colors {active
							? 'bg-foreground'
							: 'group-enabled:bg-border group-enabled:group-hover:bg-edge'}"
						aria-hidden="true"
					></span>
				</button>
			{:else}
				<div class={CELL} title={figure.hint}>{@render content()}</div>
			{/if}
		{/each}
	</div>
</div>
