<script lang="ts">
	import QuietChoice from '#lib/components/form/quiet-choice.svelte';
	import SelectField from '#lib/components/form/select-field.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { CHART_TYPES, chartTypeLabel, type ChartType } from '#lib/features/usage/chart-type.ts';
	import {
		dimensionNoun,
		isDerivedDimension,
		type UsageDimension
	} from '#lib/features/usage/group.ts';
	import type { UsageMetric } from '#lib/features/usage/metric.ts';
	import {
		BUCKET_CHOICES,
		automaticIntervalLabel,
		baselineOf,
		bucketName,
		type ResolvedRangeKey,
		type SeriesBucket
	} from '#lib/features/usage/range.ts';
	import { bucketLabel } from '#lib/features/usage/chart-math.ts';
	import type {
		GroupedSeriesResult,
		UsageTotals,
		UsageTrendPoint
	} from '#lib/features/usage/types.ts';
	import UsageHeadline from './usage-headline.svelte';
	import UsageChart from './usage-chart.svelte';
	import UsageLegend from './usage-legend.svelte';

	let {
		totals,
		prevTotals,
		comparison,
		range,
		comparedWith,
		period,
		dates,
		trend,
		grouped,
		groupBy,
		bucket,
		onBucket,
		metric: picked,
		onMetric,
		chart,
		onChart
	}: {
		totals: UsageTotals;
		prevTotals: UsageTotals | null;
		comparison: 'pending' | 'ready' | 'failed';
		range: ResolvedRangeKey;
		comparedWith: string;
		period: string;
		dates: string | null;
		/** the figures per bucket; empty while they stream in */
		trend: UsageTrendPoint[];
		grouped: GroupedSeriesResult;
		groupBy: UsageDimension;
		bucket: string;
		onBucket: (bucket: string) => void;
		metric: UsageMetric;
		onMetric: (metric: UsageMetric) => void;
		chart: ChartType;
		onChart: (chart: ChartType) => void;
	} = $props();

	const METRICS: readonly UsageMetric[] = ['cost', 'requests', 'tokens'];
	// While the interval is automatic, the control says which one that is.
	const intervals = $derived(
		BUCKET_CHOICES.map((key) => ({
			value: key as string,
			label:
				key !== 'auto'
					? bucketName(key)
					: bucket === 'auto'
						? automaticIntervalLabel(grouped.unit)
						: m.usage_interval_automatic()
		}))
	);
	const chartTypes = CHART_TYPES.map((value) => ({ value, label: chartTypeLabel(value) }));

	// One request has several token types, so requests cannot be counted per type.
	const metrics = $derived(
		isDerivedDimension(groupBy) ? METRICS.filter((m) => m !== 'requests') : METRICS
	);
	const metric = $derived<UsageMetric>(metrics.includes(picked) ? picked : 'cost');
	const title = $derived(chartTitle(metric, grouped.unit, dimensionNoun(groupBy)));
	const baseline = $derived(baselineOf(range, comparedWith));

	let highlighted = $state<string | null>(null);
	// The keys of one dimension mean nothing to the next. Passed through a derived, because every
	// refresh replaces the data, and that alone must not bring hidden series back.
	const dim = $derived(groupBy);
	let hidden = $derived.by<string[]>(() => {
		void dim;
		return [];
	});
	const id = $props.id();

	let active = $state<number | null>(null);
	const point = $derived.by(() => {
		const at = active === null ? undefined : grouped.buckets[active];
		// While the points stream in, the figures stay those of the whole window.
		if (active === null || at === undefined || trend[active]?.bucket !== at) return null;
		return { label: bucketLabel(at, grouped.unit), index: active };
	});

	/** "Spend per day by model": one sentence per metric and interval, the dimension in it. */
	function chartTitle(figure: UsageMetric, unit: SeriesBucket, dimension: string): string {
		const p = { dimension };
		switch (figure) {
			case 'cost':
				return unit === 'hour'
					? m.usage_chart_title_cost_hour(p)
					: unit === 'day'
						? m.usage_chart_title_cost_day(p)
						: unit === 'week'
							? m.usage_chart_title_cost_week(p)
							: m.usage_chart_title_cost_month(p);
			case 'requests':
				return unit === 'hour'
					? m.usage_chart_title_requests_hour(p)
					: unit === 'day'
						? m.usage_chart_title_requests_day(p)
						: unit === 'week'
							? m.usage_chart_title_requests_week(p)
							: m.usage_chart_title_requests_month(p);
			case 'tokens':
				return unit === 'hour'
					? m.usage_chart_title_tokens_hour(p)
					: unit === 'day'
						? m.usage_chart_title_tokens_day(p)
						: unit === 'week'
							? m.usage_chart_title_tokens_week(p)
							: m.usage_chart_title_tokens_month(p);
		}
	}
</script>

<section aria-labelledby={id}>
	<h2 {id} class="sr-only">{title}</h2>
	<UsageHeadline
		{totals}
		{prevTotals}
		{comparison}
		{comparedWith}
		{period}
		{dates}
		{metric}
		{metrics}
		{baseline}
		{onMetric}
		{trend}
		{point}
	/>
	<div class="mt-8 mb-5 flex items-center justify-between gap-3">
		<QuietChoice label={m.usage_show_as()} value={chart} options={chartTypes} onchange={onChart} />
		<SelectField
			aria-label={m.usage_interval_label()}
			value={bucket}
			options={intervals}
			onValueChange={onBucket}
			class="w-32 min-w-0 bg-transparent hover:bg-muted sm:w-44"
		/>
	</div>
	<UsageChart
		label={title}
		buckets={grouped.buckets}
		series={grouped.series}
		unit={grouped.unit}
		dim={groupBy}
		{metric}
		type={chart}
		{highlighted}
		{hidden}
		bind:active
	/>
	{#if grouped.series.length > 1}
		<UsageLegend
			series={grouped.series}
			dim={groupBy}
			{metric}
			onhighlight={(key) => (highlighted = key)}
			bind:hidden
		/>
	{/if}
</section>
