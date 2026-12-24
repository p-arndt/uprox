<script lang="ts">
	import { colorForSeries } from '$lib/features/usage/colors';
	import {
		axisLabel,
		axisScale,
		bucketCenterPct,
		bucketLabel,
		bucketTotals,
		hoverRows,
		segmentHeights,
		tickEvery,
		topSegmentIndex,
		valueMatrix
	} from '$lib/features/usage/chart-math';
	import { valueLabel, type UsageDimension } from '$lib/features/usage/group';
	import { formatMetric, type UsageMetric } from '$lib/features/usage/metric';
	import type { SeriesBucket } from '$lib/features/usage/range';
	import type { GroupedSeries } from '$lib/features/usage/types';

	// Stacked bars over time. All numbers come from chart-math; this only lays them out.
	let {
		label,
		buckets,
		series,
		unit,
		dim,
		metric,
		highlighted = null,
		hidden = []
	}: {
		/** what is drawn, e.g. "Spend per day by model" */
		label: string;
		buckets: string[];
		/** largest first; the index is the colour rank */
		series: GroupedSeries[];
		unit: SeriesBucket;
		dim: UsageDimension;
		metric: UsageMetric;
		/** dims every other series */
		highlighted?: string | null;
		/** keys left out of the stack and the scale */
		hidden?: string[];
	} = $props();

	const TOOLTIP_ROWS = 9;
	const LABEL_WIDTH = 76;

	// A series keeps the rank of the full list: hiding one must not repaint the others.
	const drawn = $derived(
		series
			.map((s, rank) => ({
				key: s.key,
				label: valueLabel(dim, s.key, s.label),
				points: s.points,
				color: colorForSeries(dim, s.key, rank)
			}))
			.filter((s) => !hidden.includes(s.key))
	);
	const values = $derived(valueMatrix(drawn, buckets.length, metric));
	const totals = $derived(bucketTotals(values, buckets.length));
	const scale = $derived(axisScale(totals, metric));
	const heights = $derived(segmentHeights(values, scale.peak));
	const empty = $derived(totals.every((v) => v <= 0));

	let width = $state(0);
	const every = $derived(
		tickEvery(buckets.length, Math.min(8, Math.floor(width / LABEL_WIDTH) || 8))
	);

	let active = $state<number | null>(null);
	const rows = $derived(
		active === null
			? []
			: hoverRows(
					drawn,
					drawn.map((s) => s.color),
					values,
					totals,
					active
				)
	);
	const at = (i: number) => bucketLabel(buckets[i] ?? '', unit);

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') active = null;
		const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
		if (!step || buckets.length === 0) return;
		event.preventDefault();
		const from = active ?? (step > 0 ? -1 : buckets.length);
		active = Math.min(buckets.length - 1, Math.max(0, from + step));
	}

	// Touch has no hover, so a tap shows a bucket and a second tap lets go of it.
	function onpointerup(event: PointerEvent, i: number) {
		if (event.pointerType !== 'mouse') active = active === i ? null : i;
	}
</script>

{#if empty}
	<p class="flex h-56 items-center text-muted-foreground sm:h-70">
		No {metric === 'cost' ? 'spend' : metric} in this range.
	</p>
{:else}
	<div class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 pt-2">
		<!-- An invisible copy of the widest label gives the column its width. -->
		<div class="relative h-50 text-right text-xs text-muted-foreground tabular-nums sm:h-64">
			{#each scale.ticks as value, i (i)}
				<span class="invisible block h-0" aria-hidden="true">{axisLabel(value, metric)}</span>
				<span
					class="absolute right-0 -translate-y-1/2"
					style:top="{(i / (scale.ticks.length - 1)) * 100}%"
				>
					{axisLabel(value, metric)}
				</span>
			{/each}
		</div>

		<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
		<div
			role="group"
			aria-label="{label}. Use the arrow keys to read each bar."
			tabindex="0"
			class="relative h-50 rounded-sm sm:h-64"
			bind:clientWidth={width}
			{onkeydown}
			onpointerleave={(event) => event.pointerType === 'mouse' && (active = null)}
			onblur={() => (active = null)}
		>
			<div class="pointer-events-none absolute inset-0" aria-hidden="true">
				{#each scale.ticks, i (i)}
					<div
						class="absolute inset-x-0 border-t {i === scale.ticks.length - 1 ? 'border-edge' : ''}"
						style:top="{(i / (scale.ticks.length - 1)) * 100}%"
					></div>
				{/each}
			</div>
			<div class="absolute inset-0 flex" aria-hidden="true">
				{#each buckets as bucket, b (bucket)}
					{@const top = topSegmentIndex(heights, b)}
					<div
						role="presentation"
						class="flex h-full min-w-0 flex-1 flex-col-reverse items-center px-px {active === b
							? 'bg-foreground/5'
							: ''}"
						onpointerenter={(event) => event.pointerType === 'mouse' && (active = b)}
						onpointerup={(event) => onpointerup(event, b)}
					>
						{#each drawn as s, i (s.key)}
							{@const height = heights[i]?.[b] ?? 0}
							{#if height > 0}
								<!-- The gap to the next segment is taken from the segment, so heights stay true. -->
								<div
									class="w-full max-w-6 shrink-0 border-background bg-clip-padding {i === top
										? 'rounded-t-[4px]'
										: 'border-t-2'}"
									style:height="{height}%"
									style:background-color={s.color}
									style:opacity={highlighted && highlighted !== s.key ? 0.25 : 1}
								></div>
							{/if}
						{/each}
					</div>
				{/each}
			</div>

			{#if active !== null}
				{@const center = bucketCenterPct(active, buckets.length)}
				{@const left = active < buckets.length / 2}
				<div
					class="pointer-events-none absolute top-1 z-20 w-72 max-w-[calc(100%-1rem)] rounded-lg border bg-popover p-3 shadow-md max-sm:right-2! max-sm:left-2! max-sm:w-auto"
					style:left={left ? `calc(${center}% + 1.25rem)` : undefined}
					style:right={left ? undefined : `calc(${100 - center}% + 1.25rem)`}
				>
					<p class="flex justify-between gap-3 font-medium">
						<span>{at(active)}</span>
						<span class="tabular-nums">{formatMetric(totals[active] ?? 0, metric)}</span>
					</p>
					<ul class="mt-1.5 grid gap-1 text-xs">
						{#each rows.slice(0, TOOLTIP_ROWS) as row (row.key)}
							<li class="flex items-center gap-2">
								<span class="size-2 shrink-0 rounded-[2px]" style:background-color={row.color}
								></span>
								<span class="min-w-0 flex-1 truncate text-muted-foreground">{row.label}</span>
								<span class="tabular-nums">{formatMetric(row.value, metric)}</span>
							</li>
						{/each}
					</ul>
				</div>
			{/if}
		</div>

		<div class="relative col-start-2 mt-1.5 h-4 text-xs text-muted-foreground" aria-hidden="true">
			{#each buckets as bucket, i (bucket)}
				{#if i % every === 0}
					<span
						class="absolute whitespace-nowrap {i === 0 && buckets.length > 8
							? ''
							: '-translate-x-1/2'}"
						style:left="{i === 0 && buckets.length > 8 ? 0 : bucketCenterPct(i, buckets.length)}%"
					>
						{unit === 'week' ? bucketLabel(bucket, 'day') : bucketLabel(bucket, unit)}
					</span>
				{/if}
			{/each}
		</div>
	</div>
	<p class="sr-only" aria-live="polite">
		{#if active !== null}
			{at(active)}: {formatMetric(totals[active] ?? 0, metric)}. {rows
				.map((r) => `${r.label} ${formatMetric(r.value, metric)}`)
				.join(', ')}
		{/if}
	</p>
{/if}

<!-- A table ignores the size of sr-only, so its wrapper carries the class. -->
<div class="sr-only">
	<table>
		<caption>{label}</caption>
		<thead>
			<tr>
				<th scope="col">Time (UTC)</th>
				{#each drawn as s (s.key)}<th scope="col">{s.label}</th>{/each}
				<th scope="col">Total</th>
			</tr>
		</thead>
		<tbody>
			{#each buckets as bucket, b (bucket)}
				<tr>
					<th scope="row">{at(b)}</th>
					{#each drawn as s, i (s.key)}
						<td>{formatMetric(values[i]?.[b] ?? 0, metric)}</td>
					{/each}
					<td>{formatMetric(totals[b] ?? 0, metric)}</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>
