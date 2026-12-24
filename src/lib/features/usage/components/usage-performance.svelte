<script lang="ts">
	import DataTable from '#lib/components/data/data-table.svelte';
	import type { Column } from '#lib/components/data/data-table.ts';
	import StatLine, { type Stat } from '#lib/components/data/stat-line.svelte';
	import type { ChartType } from '#lib/features/usage/chart-type.ts';
	import { valueLabel } from '#lib/features/usage/group.ts';
	import type { UsagePerformance, UsageTotals } from '#lib/features/usage/types.ts';
	import { formatCount, formatDuration, formatPct, formatUsd } from '#lib/format.ts';
	import TimeChart from './time-chart.svelte';

	let { performance, totals }: { performance: UsagePerformance; totals: UsageTotals } = $props();

	const LINES: ChartType = 'lines';
	type Problem = UsagePerformance['problems'][number];

	const share = (requests: number) => formatPct(totals.requests ? requests / totals.requests : 0);
	const stats = $derived<Stat[]>([
		{ label: 'Median response time', value: formatDuration(performance.latencyP50) },
		{
			label: '95th percentile',
			value: formatDuration(performance.latencyP95),
			note: '1 in 20 takes longer'
		},
		{
			label: 'Median time to first byte',
			value: formatDuration(performance.firstByteP50),
			note: 'streamed answers'
		},
		{
			label: 'Output speed',
			value: performance.tokensPerSecond === null ? '—' : formatCount(performance.tokensPerSecond),
			note: 'tokens per second, streamed'
		},
		{ label: 'Failed', value: share(totals.errors), note: 'of requests' },
		{ label: 'Refused', value: share(totals.denied), note: 'of requests' },
		{
			label: 'Answered from the uprox cache',
			value: formatCount(performance.cacheHits),
			note: `saved ${formatUsd(performance.savedUsd)}`
		}
	]);
	const series = $derived([
		{
			key: 'p95',
			label: '95th percentile',
			color: 'var(--series-2)',
			values: performance.points.map((p) => p.latencyP95)
		},
		{
			key: 'p50',
			label: 'Median',
			color: 'var(--series-1)',
			values: performance.points.map((p) => p.latencyP50)
		},
		{
			key: 'first',
			label: 'Median to first byte',
			color: 'var(--series-3)',
			values: performance.points.map((p) => p.firstByteP50)
		}
	]);
	const columns: Column<Problem>[] = [
		{ key: 'code', label: 'Status', text: (p) => p.statusCode },
		{ key: 'outcome', label: 'Outcome', text: (p) => valueLabel('status', p.status, p.status) },
		{ key: 'requests', label: 'Requests', text: (p) => formatCount(p.requests), numeric: true },
		{ key: 'share', label: 'Share of all', text: (p) => share(p.requests), numeric: true }
	];
	const id = $props.id();
</script>

<div class="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-10">
	<StatLine {stats} />
	<section aria-labelledby="{id}-time">
		<h3 id="{id}-time" class="mb-3 font-medium">Response time per {performance.unit}</h3>
		<TimeChart
			label="Response time per {performance.unit}"
			buckets={performance.points.map((p) => p.bucket)}
			{series}
			unit={performance.unit}
			figure="duration"
			type={LINES}
			additive={false}
			emptyText="No request reached a provider in this range."
		/>
		<ul class="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
			{#each series as s (s.key)}
				<li class="flex items-center gap-2">
					<span class="h-0.5 w-4 rounded-full" style:background-color={s.color}></span>{s.label}
				</li>
			{/each}
		</ul>
	</section>
	<section aria-labelledby="{id}-problems">
		<h3 id="{id}-problems" class="mb-3 font-medium">Failed and refused by status</h3>
		{#if performance.problems.length}
			<DataTable
				caption="Failed and refused requests by status"
				{columns}
				rows={performance.problems}
				rowKey={(p) => `${p.status}-${p.statusCode}`}
			/>
		{:else}
			<p class="text-muted-foreground">Every request in this range was answered.</p>
		{/if}
	</section>
</div>
