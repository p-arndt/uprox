<script lang="ts" module>
	export interface TimeSeries {
		key: string;
		label: string;
		/** a CSS colour */
		color: string;
		/** one per bucket; null where nothing was measured */
		values: (number | null)[];
	}
</script>

<script lang="ts">
	import {
		areaPath,
		axisLabel,
		axisScale,
		bucketCenterPct,
		bucketLabel,
		bucketTotals,
		formatFigure,
		hoverRows,
		linePath,
		segmentHeights,
		stackEdges,
		tickEvery,
		type ChartFigure
	} from '#lib/features/usage/chart-math.ts';
	import type { ChartType } from '#lib/features/usage/chart-type.ts';
	import type { SeriesBucket } from '#lib/features/usage/range.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { formatUsdFixed } from '#lib/format.ts';

	// Series over time. All numbers come from chart-math; this only lays them out.
	let {
		label,
		buckets,
		series,
		unit,
		figure,
		type = 'bars',
		additive = true,
		highlighted = null,
		active = $bindable(null),
		emptyText
	}: {
		/** what is drawn, e.g. "Spend per day by model" */
		label: string;
		buckets: string[];
		/** the first one is the bottom of the stack */
		series: TimeSeries[];
		unit: SeriesBucket;
		figure: ChartFigure;
		/** bars and areas are stacked, lines all start at zero */
		type?: ChartType;
		/** false where a sum of the series means nothing, such as percentiles */
		additive?: boolean;
		/** dims every other series */
		highlighted?: string | null;
		/** the bucket pointed at */
		active?: number | null;
		emptyText: string;
	} = $props();

	const TOOLTIP_ROWS = 9;
	const LABEL_WIDTH = 76;
	const DAY_LABEL_WIDTH = 40;

	const values = $derived(series.map((s) => s.values.map((v) => v ?? 0)));
	const totals = $derived(bucketTotals(values, buckets.length));
	const scale = $derived(axisScale(type === 'lines' ? values.flat() : totals, figure));
	const heights = $derived(segmentHeights(values, scale.peak));
	const empty = $derived(totals.every((v) => v <= 0));
	const lines = $derived(
		series.map((s) => linePath(s.values.map((v) => (v === null ? null : (v / scale.peak) * 100))))
	);
	const edges = $derived(stackEdges(heights, buckets.length));

	/** Within one day the hours say enough. */
	const oneDay = $derived(
		unit === 'hour' && buckets[0]?.slice(0, 10) === buckets.at(-1)?.slice(0, 10)
	);

	let width = $state(0);
	const gap = $derived(Math.max(1, Math.min(6, (width / buckets.length) * 0.18)));
	const every = $derived(
		tickEvery(buckets.length, Math.min(8, Math.floor(width / LABEL_WIDTH) || 8))
	);
	// The first label stands under its bar like all others, unless it would stick out on the left.
	const firstFits = $derived(
		(width || 1000) / buckets.length >= (unit === 'hour' && !oneDay ? LABEL_WIDTH : DAY_LABEL_WIDTH)
	);

	const rows = $derived(
		active === null
			? []
			: hoverRows(
					series,
					series.map((s) => s.color),
					values,
					totals,
					active
				)
	);
	const tick = (bucket: string) =>
		oneDay ? bucket.slice(11, 16) : bucketLabel(bucket, unit === 'week' ? 'day' : unit);
	const at = (i: number) => bucketLabel(buckets[i] ?? '', unit);
	const format = (value: number) => formatFigure(value, figure);
	/** In the list of a point all amounts have the same decimals: cents, or more below a dollar. */
	const part = (value: number) =>
		figure === 'cost'
			? formatUsdFixed(value, (totals[active ?? 0] ?? 0) >= 1 ? 2 : 4)
			: format(value);
	const opacity = (key: string) => (highlighted && highlighted !== key ? 0.25 : 1);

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
		{emptyText}
	</p>
{:else}
	<div class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2.5 pt-2">
		<!-- An invisible copy of the widest label gives the column its width. -->
		<div
			class="relative col-start-2 row-start-1 h-50 text-right text-xs text-muted-foreground tabular-nums sm:h-64"
		>
			{#each scale.ticks as value, i (i)}
				<span class="invisible block h-0" aria-hidden="true">
					{axisLabel(value, figure, scale.step)}
				</span>
				<span
					class="absolute right-0 -translate-y-1/2"
					style:top="{(i / (scale.ticks.length - 1)) * 100}%"
				>
					{axisLabel(value, figure, scale.step)}
				</span>
			{/each}
		</div>

		<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
		<div
			role="group"
			aria-label={m.usage_chart_group_label({ label })}
			tabindex="0"
			class="relative col-start-1 row-start-1 h-50 rounded-sm sm:h-64"
			bind:clientWidth={width}
			{onkeydown}
			onpointerleave={(event) => event.pointerType === 'mouse' && (active = null)}
			onblur={() => (active = null)}
		>
			<div class="pointer-events-none absolute inset-0" aria-hidden="true">
				{#each scale.ticks, i (i)}
					<div
						class="absolute inset-x-0 border-t {i === scale.ticks.length - 1
							? ''
							: 'border-dashed'}"
						style:top="{(i / (scale.ticks.length - 1)) * 100}%"
					></div>
				{/each}
			</div>
			<div class="absolute inset-0 flex" aria-hidden="true">
				{#each buckets as bucket, b (bucket)}
					<div
						role="presentation"
						class="flex h-full min-w-0 flex-1 flex-col-reverse items-center transition-opacity duration-100 {active ===
							null || type !== 'bars'
							? ''
							: active === b
								? ''
								: 'opacity-45'} {active === b && type !== 'bars' ? 'bg-foreground/5' : ''}"
						style:padding-inline="{gap / 2}px"
						onpointerenter={(event) => event.pointerType === 'mouse' && (active = b)}
						onpointerup={(event) => onpointerup(event, b)}
					>
						{#each type === 'bars' ? series : [] as s, i (s.key)}
							{const height = $derived(heights[i]?.[b] ?? 0)}
							{#if height > 0}
								<!-- The gap to the next segment is taken from the segment, so heights stay true. -->
								<div
									class="relative w-full max-w-16 shrink-0 transition-opacity duration-100"
									style:height="{height}%"
									style:opacity={opacity(s.key)}
								>
									<div
										class="absolute inset-x-0 top-[min(2px,25%)] bottom-0 rounded-[3px]"
										style:background-color={s.color}
									></div>
								</div>
							{/if}
						{/each}
					</div>
				{/each}
			</div>

			{#if type !== 'bars'}
				<svg
					class="pointer-events-none absolute inset-0 size-full overflow-visible"
					viewBox="0 0 100 100"
					preserveAspectRatio="none"
					aria-hidden="true"
				>
					{#each series as s, i (s.key)}
						{const edge = $derived(edges[i])}
						{#if type === 'area' && edge}
							<path d={areaPath(edge)} fill={s.color} opacity={opacity(s.key) * 0.35} />
						{/if}
						<path
							d={type === 'area' && edge ? linePath(edge.upper) : lines[i]}
							fill="none"
							stroke={s.color}
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							vector-effect="non-scaling-stroke"
							opacity={opacity(s.key)}
						/>
					{/each}
				</svg>
			{/if}

			{#if active !== null}
				{const center = $derived(bucketCenterPct(active, buckets.length))}
				{const left = $derived(active < buckets.length / 2)}
				<div
					class="pointer-events-none absolute top-1 z-20 w-72 max-w-[calc(100%-1rem)] rounded-xl bg-popover p-3 shadow-lg ring-1 ring-foreground/10 max-sm:right-2! max-sm:left-2! max-sm:w-auto"
					style:left={left ? `calc(${center}% + 1.25rem)` : undefined}
					style:right={left ? undefined : `calc(${100 - center}% + 1.25rem)`}
				>
					<p class="flex justify-between gap-3 font-medium">
						<span>{at(active)}</span>
						{#if additive}<span class="tabular-nums">{format(totals[active] ?? 0)}</span>{/if}
					</p>
					{#if rows.length}
						<ul class="mt-2 grid gap-1.5">
							{#each rows.slice(0, TOOLTIP_ROWS) as row (row.key)}
								<li class="flex items-center gap-2">
									<span class="h-4 w-1 shrink-0 rounded-full" style:background-color={row.color}
									></span>
									<span class="min-w-0 flex-1 truncate">{row.label}</span>
									<span class="tabular-nums">{part(row.value)}</span>
								</li>
							{/each}
						</ul>
					{/if}
				</div>
			{/if}
		</div>

		<div class="relative col-start-1 mt-1.5 h-4 text-xs text-muted-foreground" aria-hidden="true">
			{#each buckets as bucket, i (bucket)}
				{#if i % every === 0}
					{const flush = $derived(i === 0 && !firstFits)}
					<span
						class="absolute whitespace-nowrap {flush ? '' : '-translate-x-1/2'}"
						style:left="{flush ? 0 : bucketCenterPct(i, buckets.length)}%"
					>
						{tick(bucket)}
					</span>
				{/if}
			{/each}
		</div>
	</div>
	<p class="sr-only" aria-live="polite">
		{#if active !== null}
			{const rowsText = $derived(
				rows.map((r) => m.usage_point_row({ label: r.label, value: format(r.value) })).join(', ')
			)}
			{additive
				? m.usage_point_announce_total({
						bucket: at(active),
						total: format(totals[active] ?? 0),
						rows: rowsText
					})
				: m.usage_point_announce({ bucket: at(active), rows: rowsText })}
		{/if}
	</p>
{/if}

<!-- A table ignores the size of sr-only, so its wrapper carries the class. -->
<div class="sr-only">
	<table>
		<caption>{label}</caption>
		<thead>
			<tr>
				<th scope="col">{m.usage_time_utc()}</th>
				{#each series as s (s.key)}<th scope="col">{s.label}</th>{/each}
				{#if additive}<th scope="col">{m.usage_total()}</th>{/if}
			</tr>
		</thead>
		<tbody>
			{#each buckets as bucket, b (bucket)}
				<tr>
					<th scope="row">{at(b)}</th>
					{#each series as s (s.key)}
						{const value = $derived(s.values[b] ?? null)}
						<td>{value === null ? m.usage_no_data() : format(value)}</td>
					{/each}
					{#if additive}<td>{format(totals[b] ?? 0)}</td>{/if}
				</tr>
			{/each}
		</tbody>
	</table>
</div>
