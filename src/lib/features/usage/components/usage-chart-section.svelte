<script lang="ts">
	import QuietChoice from '#lib/components/form/quiet-choice.svelte';
	import SelectField from '#lib/components/form/select-field.svelte';
	import { CHART_TYPES, type ChartType } from '#lib/features/usage/chart-type.ts';
	import {
		dimensionLabel,
		isDerivedDimension,
		type UsageDimension
	} from '#lib/features/usage/group.ts';
	import { metricValue, type UsageMetric } from '#lib/features/usage/metric.ts';
	import { BUCKET_OPTIONS } from '#lib/features/usage/range.ts';
	import { bucketLabel } from '#lib/features/usage/chart-math.ts';
	import type {
		GroupedSeriesResult,
		UsageSeriesPoint,
		UsageTotals
	} from '#lib/features/usage/types.ts';
	import UsageHeadline from './usage-headline.svelte';
	import UsageChart from './usage-chart.svelte';
	import UsageLegend from './usage-legend.svelte';

	let {
		totals,
		prevTotals,
		trend,
		comparison,
		comparedWith,
		period,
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
		trend: UsageSeriesPoint[];
		comparison: 'pending' | 'ready' | 'failed';
		comparedWith: string;
		period: string;
		grouped: GroupedSeriesResult;
		groupBy: UsageDimension;
		bucket: string;
		onBucket: (bucket: string) => void;
		metric: UsageMetric;
		onMetric: (metric: UsageMetric) => void;
		chart: ChartType;
		onChart: (chart: ChartType) => void;
	} = $props();

	const METRICS = [
		{ value: 'cost', label: 'Spend' },
		{ value: 'requests', label: 'Requests' },
		{ value: 'tokens', label: 'Tokens' }
	] as const;
	const BUCKETS = BUCKET_OPTIONS.map(({ key, label }) => ({
		value: key as string,
		label: key === 'auto' ? 'Automatic' : label
	}));

	// One request has several token types, so requests cannot be counted per type.
	const metrics = $derived(
		isDerivedDimension(groupBy) ? METRICS.filter((m) => m.value !== 'requests') : METRICS
	);
	const metric = $derived<UsageMetric>(metrics.some((m) => m.value === picked) ? picked : 'cost');
	const title = $derived(
		`${METRICS.find((m) => m.value === metric)?.label} per ${grouped.unit} by ${dimensionLabel(groupBy).toLowerCase()}`
	);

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
		const bucket = active === null ? undefined : grouped.buckets[active];
		if (active === null || bucket === undefined) return null;
		const at = active;
		const sum = (of: UsageMetric) =>
			grouped.series.reduce((all, s) => all + metricValue(s.points[at], of), 0);
		return {
			label: bucketLabel(bucket, grouped.unit),
			values: { cost: sum('cost'), requests: sum('requests'), tokens: sum('tokens') }
		};
	});
</script>

<section aria-labelledby={id}>
	<h2 {id} class="sr-only">{title}</h2>
	<UsageHeadline
		{totals}
		{prevTotals}
		{trend}
		{comparison}
		{comparedWith}
		{period}
		{metric}
		metrics={metrics.map((m) => m.value)}
		{onMetric}
		{point}
	/>
	<div class="mt-8 mb-5 flex items-center justify-between gap-3">
		<QuietChoice label="Show as" value={chart} options={CHART_TYPES} onchange={onChart} />
		<SelectField
			aria-label="Interval"
			value={bucket}
			options={BUCKETS}
			onValueChange={onBucket}
			class="w-32 min-w-0"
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
