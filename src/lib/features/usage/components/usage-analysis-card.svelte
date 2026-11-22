<script lang="ts">
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import UsageStackedChart from '#lib/features/usage/components/usage-stacked-chart.svelte';
	import UsageLegend from '#lib/features/usage/components/usage-legend.svelte';
	import { BUCKET_OPTIONS } from '#lib/features/usage/range.ts';
	import {
		dimensionLabel,
		isDerivedDimension,
		type UsageDimension
	} from '#lib/features/usage/group.ts';
	import type { GroupedSeriesResult } from '#lib/features/usage/types.ts';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import type { UsageMetric } from '#lib/features/usage/metric.ts';
	import type { ChartMode } from '#lib/features/usage/chart-math.ts';
	import type { ResolvedPathname } from '$app/types';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';

	// The chart card: metric switcher, display options, the stacked chart, its
	// legend, and the granularity control directly under the axis it changes.
	// "Token types" is a second stack over the same buckets, split by token type
	// rather than by the grouping, so it arrives on its own stream.

	let {
		grouped,
		tokenTypes,
		groupBy,
		rangeLabel,
		bucket,
		bucketHref,
		metric: pickedMetric,
		onMetric
	}: {
		grouped: GroupedSeriesResult;
		/** the token-type stack; undefined while it streams in */
		tokenTypes: GroupedSeriesResult | undefined;
		groupBy: UsageDimension;
		rangeLabel: string;
		bucket: string;
		bucketHref: (key: string) => ResolvedPathname;
		/** the metric the reader picked; URL state, owned by the page's view */
		metric: UsageMetric;
		onMetric: (metric: UsageMetric) => void;
	} = $props();

	const ALL_METRICS: { key: UsageMetric; label: string }[] = [
		{ key: 'cost', label: 'Spend' },
		{ key: 'requests', label: 'Requests' },
		{ key: 'tokens', label: 'Tokens' },
		{ key: 'tokenTypes', label: 'Token types' }
	];
	// A request contributes to several meters — and so to several billing lines —
	// at once, so it can't be attributed to one. On those groupings the requests
	// metric is dropped rather than shown as a flat zero.
	const derivedDimension = $derived(isDerivedDimension(groupBy));
	const METRICS = $derived(
		derivedDimension ? ALL_METRICS.filter((m) => m.key !== 'requests') : ALL_METRICS
	);
	const metric = $derived<UsageMetric>(
		derivedDimension && pickedMetric === 'requests' ? 'cost' : pickedMetric
	);
	const byType = $derived(metric === 'tokenTypes');
	// the series the chart draws: the grouping's, or the token types' when picked
	const shown = $derived(byType ? tokenTypes : grouped);
	// the token-type bands are meters, so they take the meter palette; the chart
	// still plots tokens, which is what each band's value is in
	const dim = $derived(byType ? 'meter' : groupBy);
	const plotMetric = $derived<UsageMetric>(byType ? 'tokens' : metric);

	type ChartType = 'bars' | 'area';
	let chartType = $state<ChartType>('bars');
	// Normalized and cumulative are mutually exclusive — a running total rescaled
	// to 100% per bucket is a chart of nothing — so they are one mode, and
	// turning one switch on implicitly turns the other off.
	let mode = $state<ChartMode>('absolute');
	let highlighted = $state<string | null>(null);
	// Series toggled off from the legend. Owned here so the chart and the legend
	// share one source of truth; reset whenever the grouping changes, since the
	// keys of the old dimension mean nothing to the new one.
	let hidden = $derived.by<string[]>(() => {
		void groupBy;
		void metric;
		return [];
	});

	function setMode(target: Exclude<ChartMode, 'absolute'>, on: boolean) {
		if (on) mode = target;
		else if (mode === target) mode = 'absolute';
	}

	const UNIT_ADVERB: Record<string, string> = {
		hour: 'hourly',
		day: 'daily',
		week: 'weekly',
		month: 'monthly'
	};

	const metricLabel = $derived(METRICS.find((m) => m.key === metric)?.label ?? 'Spend');
	const shape = $derived(
		mode === 'normalized'
			? '100% stacked'
			: mode === 'cumulative'
				? 'accumulated'
				: (UNIT_ADVERB[(shown ?? grouped).unit] ?? (shown ?? grouped).unit)
	);
	const stackedBy = $derived(
		byType ? 'by token type' : `by ${dimensionLabel(groupBy).toLowerCase()}`
	);
	// what the options chip spells out, so a non-default chart is never a
	// surprise hidden behind an icon
	const activeOptions = $derived(
		[
			chartType === 'area' ? 'Area' : null,
			mode === 'cumulative' ? 'Accumulated' : mode === 'normalized' ? '100%' : null
		].filter((o): o is string => o !== null)
	);
</script>

<Card.Root>
	<Card.Header
		class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:space-y-0"
	>
		<div>
			<Card.Title>{metricLabel} over time</Card.Title>
			<Card.Description>
				{shape} · {stackedBy} · {rangeLabel}
			</Card.Description>
		</div>
		<div class="flex shrink-0 flex-wrap items-center gap-2">
			<div class="flex gap-1 rounded-lg border p-0.5" role="group" aria-label="Chart metric">
				{#each METRICS as m (m.key)}
					<button
						type="button"
						aria-pressed={m.key === metric}
						onclick={() => onMetric(m.key)}
						class="rounded-md px-3 py-1 text-sm font-medium transition-colors {m.key === metric
							? 'bg-accent text-accent-foreground'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						{m.label}
					</button>
				{/each}
			</div>
			<Popover.Root>
				<Popover.Trigger
					class="flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-lg border px-2 transition-colors hover:bg-accent {activeOptions.length >
					0
						? 'text-accent-foreground'
						: 'text-muted-foreground'}"
					aria-label={activeOptions.length > 0
						? `Chart options (${activeOptions.join(', ')})`
						: 'Chart options'}
					title="Chart options"
				>
					<SlidersHorizontal class="size-4" />
					{#if activeOptions.length > 0}
						<span class="rounded-full bg-accent px-1.5 text-xs font-medium" aria-hidden="true">
							{activeOptions.join(' · ')}
						</span>
					{/if}
				</Popover.Trigger>
				<Popover.Content align="end" class="w-60 space-y-3">
					<div class="space-y-1.5">
						<span class="text-xs font-medium text-muted-foreground">Chart type</span>
						<div class="flex gap-1 rounded-lg border p-0.5" role="group" aria-label="Chart type">
							{#each [{ key: 'bars', label: 'Columns' }, { key: 'area', label: 'Area' }] as c (c.key)}
								<button
									type="button"
									aria-pressed={c.key === chartType}
									onclick={() => (chartType = c.key as ChartType)}
									class="flex-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors {c.key ===
									chartType
										? 'bg-accent text-accent-foreground'
										: 'text-muted-foreground hover:text-foreground'}"
								>
									{c.label}
								</button>
							{/each}
						</div>
					</div>
					<div class="flex items-center justify-between">
						<Label for="accumulated" class="text-sm font-normal">Accumulated</Label>
						<Switch
							id="accumulated"
							size="sm"
							checked={mode === 'cumulative'}
							onCheckedChange={(v) => setMode('cumulative', v)}
						/>
					</div>
					<div class="flex items-center justify-between">
						<Label for="normalized" class="text-sm font-normal">Show as 100%</Label>
						<Switch
							id="normalized"
							size="sm"
							checked={mode === 'normalized'}
							onCheckedChange={(v) => setMode('normalized', v)}
						/>
					</div>
				</Popover.Content>
			</Popover.Root>
		</div>
	</Card.Header>

	<Card.Content class="space-y-3">
		{#if shown}
			<UsageStackedChart
				buckets={shown.buckets}
				series={shown.series}
				unit={shown.unit}
				{dim}
				metric={plotMetric}
				type={chartType}
				{mode}
				{highlighted}
				{hidden}
			/>

			{#if shown.series.length > 1}
				<UsageLegend
					series={shown.series}
					{dim}
					metric={plotMetric}
					bind:highlighted
					bind:hidden={() => hidden, (v) => (hidden = v)}
				/>
			{/if}

			{#if !byType && shown.hasOthers}
				<p class="text-xs text-muted-foreground">
					Series past the top {shown.series.length - 1} are combined into “Others”.
				</p>
			{/if}
		{:else}
			<Skeleton class="h-64 w-full rounded-lg" />
		{/if}

		<!-- Granularity sits under the axis it controls. -->
		<div class="flex flex-wrap items-center gap-2 border-t pt-3">
			<span class="text-xs font-medium text-muted-foreground">Granularity</span>
			<div class="flex shrink-0 flex-wrap gap-1 rounded-lg border p-0.5">
				{#each BUCKET_OPTIONS as b (b.key)}
					<a
						href={bucketHref(b.key)}
						data-sveltekit-reset="false"
						class="rounded-md px-2.5 py-0.5 text-xs font-medium transition-colors {b.key === bucket
							? 'bg-accent text-accent-foreground'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						{b.label}
					</a>
				{/each}
			</div>
		</div>
	</Card.Content>
</Card.Root>
