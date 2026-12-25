<script lang="ts">
	import DataTable from '#lib/components/data/data-table.svelte';
	import type { Column } from '#lib/components/data/data-table.ts';
	import StatLine, { type Stat } from '#lib/components/data/stat-line.svelte';
	import type { ChartType } from '#lib/features/usage/chart-type.ts';
	import { valueLabel } from '#lib/features/usage/group.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { SeriesBucket } from '#lib/features/usage/range.ts';
	import type { UsagePerformance, UsageTotals } from '#lib/features/usage/types.ts';
	import { formatCount, formatDuration, formatPct, formatUsd } from '#lib/format.ts';
	import TimeChart from './time-chart.svelte';

	let { performance, totals }: { performance: UsagePerformance; totals: UsageTotals } = $props();

	const LINES: ChartType = 'lines';
	type Problem = UsagePerformance['problems'][number];

	function responseTimePer(unit: SeriesBucket): string {
		switch (unit) {
			case 'hour':
				return m.usage_response_time_per_hour();
			case 'day':
				return m.usage_response_time_per_day();
			case 'week':
				return m.usage_response_time_per_week();
			case 'month':
				return m.usage_response_time_per_month();
		}
	}

	const share = (requests: number) => formatPct(totals.requests ? requests / totals.requests : 0);
	const stats = $derived<Stat[]>([
		{ label: m.usage_median_response_time(), value: formatDuration(performance.latencyP50) },
		{
			label: m.usage_p95(),
			value: formatDuration(performance.latencyP95),
			note: m.usage_one_in_twenty()
		},
		{
			label: m.usage_median_time_to_first_byte(),
			value: formatDuration(performance.firstByteP50),
			note: m.usage_streamed_answers()
		},
		{
			label: m.usage_output_speed(),
			value: performance.tokensPerSecond === null ? '—' : formatCount(performance.tokensPerSecond),
			note: m.usage_tokens_per_second()
		},
		{ label: m.usage_failed(), value: share(totals.errors), note: m.usage_of_requests() },
		{ label: m.usage_refused(), value: share(totals.denied), note: m.usage_of_requests() },
		{
			label: m.usage_answered_from_cache(),
			value: formatCount(performance.cacheHits),
			note: m.usage_saved_usd({ amount: formatUsd(performance.savedUsd) })
		}
	]);
	const series = $derived([
		{
			key: 'p95',
			label: m.usage_p95(),
			color: 'var(--series-2)',
			values: performance.points.map((p) => p.latencyP95)
		},
		{
			key: 'p50',
			label: m.usage_median(),
			color: 'var(--series-1)',
			values: performance.points.map((p) => p.latencyP50)
		},
		{
			key: 'first',
			label: m.usage_median_to_first_byte(),
			color: 'var(--series-3)',
			values: performance.points.map((p) => p.firstByteP50)
		}
	]);
	const columns: Column<Problem>[] = [
		{ key: 'code', label: m.usage_status(), text: (p) => p.statusCode },
		{
			key: 'outcome',
			label: m.usage_outcome(),
			text: (p) => valueLabel('status', p.status, p.status)
		},
		{
			key: 'requests',
			label: m.usage_requests(),
			text: (p) => formatCount(p.requests),
			numeric: true
		},
		{ key: 'share', label: m.usage_share_of_all(), text: (p) => share(p.requests), numeric: true }
	];
	const id = $props.id();
	const responseTime = $derived(responseTimePer(performance.unit));
</script>

<div class="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-10">
	<StatLine {stats} />
	<section aria-labelledby="{id}-time">
		<h3 id="{id}-time" class="mb-3 font-medium">{responseTime}</h3>
		<TimeChart
			label={responseTime}
			buckets={performance.points.map((p) => p.bucket)}
			{series}
			unit={performance.unit}
			figure="duration"
			type={LINES}
			additive={false}
			emptyText={m.usage_no_provider_reached()}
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
		<h3 id="{id}-problems" class="mb-3 font-medium">{m.usage_problems_heading()}</h3>
		{#if performance.problems.length}
			<DataTable
				caption={m.usage_problems_caption()}
				{columns}
				rows={performance.problems}
				rowKey={(p) => `${p.status}-${p.statusCode}`}
			/>
		{:else}
			<p class="text-muted-foreground">{m.usage_every_answered()}</p>
		{/if}
	</section>
</div>
