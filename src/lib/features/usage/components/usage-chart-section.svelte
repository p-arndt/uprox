<script lang="ts">
	import SelectField from '$lib/components/form/select-field.svelte';
	import { CHART_TYPES, type ChartType } from '$lib/features/usage/chart-type';
	import {
		dimensionLabel,
		isDerivedDimension,
		type UsageDimension
	} from '$lib/features/usage/group';
	import type { UsageMetric } from '$lib/features/usage/metric';
	import { BUCKET_OPTIONS } from '$lib/features/usage/range';
	import type { GroupedSeriesResult } from '$lib/features/usage/types';
	import SegmentedControl from './segmented-control.svelte';
	import UsageChart from './usage-chart.svelte';
	import UsageLegend from './usage-legend.svelte';

	let {
		grouped,
		groupBy,
		bucket,
		onBucket,
		metric: picked,
		onMetric,
		chart,
		onChart
	}: {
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
</script>

<section aria-labelledby={id}>
	<div class="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
		<h2 {id} class="text-base font-semibold">{title}</h2>
		<div class="flex flex-wrap items-center gap-2">
			<SegmentedControl label="Metric" value={metric} options={metrics} onchange={onMetric} />
			<SegmentedControl label="Chart type" value={chart} options={CHART_TYPES} onchange={onChart} />
			<SelectField
				aria-label="Interval"
				value={bucket}
				options={BUCKETS}
				onValueChange={onBucket}
				class="w-32"
			/>
		</div>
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
