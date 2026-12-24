<script lang="ts">
	import FigureSwitch, { type Figure } from '#lib/components/data/figure-switch.svelte';
	import { headlineFigures, type HeadlineFigure } from '#lib/features/usage/headline.ts';
	import { formatMetric, type UsageMetric } from '#lib/features/usage/metric.ts';
	import type { UsageTotals } from '#lib/features/usage/types.ts';
	import UsageChange from './usage-change.svelte';

	// The large figures choose what the chart shows; the small ones are facts beside them.
	let {
		totals,
		prevTotals,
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
	const all = $derived(headlineFigures(totals, prevTotals));
	const facts = $derived(all.filter((figure) => !figure.metric));

	function changeText({ change }: HeadlineFigure): string {
		if (!change) return '';
		const amount = Math.round(change.amount);
		return `${amount < 0 ? '−' : '+'}${Math.abs(amount)}%`;
	}
	const figures = $derived(
		all.flatMap((figure): Figure<UsageMetric>[] =>
			figure.metric
				? [
						{
							key: figure.metric,
							label: figure.label,
							value:
								point && metrics.includes(figure.metric)
									? formatMetric(point.values[figure.metric], figure.metric)
									: figure.value,
							widest: figure.value,
							change: changeText(figure),
							disabled: !metrics.includes(figure.metric)
						}
					]
				: []
		)
	);
</script>

<div class="@container/figures">
	<!-- One line of fixed height, so that nothing below moves while pointing at the chart. -->
	<p class="flex h-7 items-center gap-2.5 text-base">
		<span class="shrink-0 font-medium">{point?.label ?? period}</span>
		{#if !point}
			<span class="truncate text-muted-foreground max-sm:hidden" title={comparedWith}>
				{comparison === 'failed' ? 'no comparison available' : `compared with ${baseline}`}
			</span>
		{/if}
	</p>
	<!-- The width decides, not the content: a figure that grows must not wrap the row. -->
	<div
		class="mt-6 flex flex-col gap-7 @[60rem]/figures:flex-row @[60rem]/figures:items-end @[60rem]/figures:justify-between"
	>
		<FigureSwitch selected={metric} {figures} comparable={point === null} onchange={onMetric} />
		<dl
			class="grid grid-cols-2 gap-x-10 gap-y-3 @[34rem]/figures:grid-cols-4 @[60rem]/figures:gap-x-8"
		>
			{#each facts as fact (fact.label)}
				<div title={fact.note}>
					<dt class="text-xs text-muted-foreground">{fact.label}</dt>
					<dd class="mt-0.5 text-lg font-semibold tracking-tight tabular-nums">{fact.value}</dd>
					<dd class="min-h-4 text-xs text-muted-foreground">
						{#if comparison !== 'failed' && fact.change !== undefined}
							<UsageChange change={fact.change} />
						{/if}
					</dd>
				</div>
			{/each}
		</dl>
	</div>
</div>
