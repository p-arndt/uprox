<script lang="ts" module>
	const YEAR = 60 * 60 * 24 * 365;
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import StatLine, { type Stat } from '#lib/components/data/stat-line.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { formatMetric, type UsageMetric } from '#lib/features/usage/metric.ts';
	import {
		hourSpan,
		TIME_ZONE_COOKIE,
		weekdayName,
		weekGrid,
		weekPeaks
	} from '#lib/features/usage/rhythm.ts';
	import type { UsageRhythm, UsageWindow } from '#lib/features/usage/types.ts';
	import { formatCount, formatPct } from '#lib/format.ts';

	let {
		rhythm,
		metric,
		window: range
	}: { rhythm: UsageRhythm; metric: UsageMetric; window: UsageWindow } = $props();

	const WEEK_MS = 7 * 86_400_000;
	const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
	const SCALE = [0, 0.25, 0.5, 0.75, 1];

	const grid = $derived(weekGrid(rhythm.cells, metric));
	const peaks = $derived(weekPeaks(grid));
	const highest = $derived(Math.max(...grid.flat()));
	const short = $derived(Date.parse(range.end) - Date.parse(range.start) < WEEK_MS);

	const emptyText = $derived(
		metric === 'cost'
			? m.usage_empty_spend()
			: metric === 'requests'
				? m.usage_empty_requests()
				: m.usage_empty_tokens()
	);
	const ofNoun = $derived(
		metric === 'cost'
			? m.usage_of_spend()
			: metric === 'requests'
				? m.usage_of_requests()
				: m.usage_of_tokens()
	);
	const unitWord = $derived(
		metric === 'cost' ? '' : metric === 'requests' ? m.usage_unit_requests() : m.usage_unit_tokens()
	);
	const caption = $derived(
		metric === 'cost'
			? m.usage_peak_caption_cost({ zone: rhythm.timeZone })
			: metric === 'requests'
				? m.usage_peak_caption_requests({ zone: rhythm.timeZone })
				: m.usage_peak_caption_tokens({ zone: rhythm.timeZone })
	);
	/** The figure as the table and the tooltip print it, with its unit where spend has none. */
	const valueText = (value: number) =>
		metric === 'cost'
			? formatMetric(value, metric)
			: metric === 'requests'
				? m.usage_value_requests({ value: formatMetric(value, metric) })
				: m.usage_value_tokens({ value: formatMetric(value, metric) });

	const minuteAt = $derived(
		rhythm.peakMinute &&
			new Intl.DateTimeFormat(getLocale(), {
				month: 'short',
				day: 'numeric',
				hour: '2-digit',
				minute: '2-digit',
				hourCycle: 'h23',
				timeZone: rhythm.timeZone
			}).format(new Date(rhythm.peakMinute.at))
	);
	const stats = $derived.by<Stat[]>(() => {
		if (!peaks) return [];
		const { weekday, hour } = peaks.slot;
		return [
			{
				label: m.usage_busiest_hour(),
				value: m.usage_weekday_hours({
					day: weekdayName(weekday, 'short'),
					hours: hourSpan(hour)
				}),
				note: valueText(grid[weekday]?.[hour] ?? 0)
			},
			{ label: m.usage_busiest_weekday(), value: weekdayName(peaks.weekday) },
			{ label: m.usage_busiest_time_of_day(), value: hourSpan(peaks.hour) },
			{
				label: m.usage_on_weekends(),
				value: formatPct(peaks.weekendShare, 0),
				note: ofNoun
			},
			...(rhythm.peakMinute
				? [
						{
							label: m.usage_most_requests_minute(),
							value: formatCount(rhythm.peakMinute.requests),
							note: minuteAt ?? undefined
						}
					]
				: [])
		];
	});

	let active = $state<{ weekday: number; hour: number } | null>(null);
	const shown = $derived(active ?? peaks?.slot ?? { weekday: 0, hour: 0 });
	const shade = (share: number) =>
		share > 0
			? `color-mix(in oklab, var(--primary) ${Math.round(12 + 88 * share)}%, var(--background))`
			: 'var(--muted)';

	// The server cannot know the zone of a browser it has never seen. The cookie is compared, not
	// the answer, so that a zone the server does not accept is asked for only once.
	onMount(() => {
		const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
		const cookie = `${TIME_ZONE_COOKIE}=${encodeURIComponent(zone)}`;
		if (!zone || zone === rhythm.timeZone || document.cookie.split('; ').includes(cookie)) return;
		document.cookie = `${cookie}; path=/; max-age=${YEAR}; samesite=lax`;
		void refreshAll();
	});
</script>

{#if !peaks}
	<p class="text-muted-foreground">{emptyText}</p>
{:else}
	<StatLine {stats} />
	<div class="mt-8 mb-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
		<p aria-hidden="true">
			{m.usage_peak_when({ day: weekdayName(shown.weekday), hours: hourSpan(shown.hour) })}
			<span class="font-medium tabular-nums">
				{formatMetric(grid[shown.weekday]?.[shown.hour] ?? 0, metric)}
			</span>
			{unitWord}
		</p>
		<p class="flex items-center gap-1 text-xs text-muted-foreground" aria-hidden="true">
			<span class="mr-1">{m.usage_less()}</span>
			{#each SCALE as share (share)}
				<span class="size-3 rounded-[2px]" style:background-color={shade(share)}></span>
			{/each}
			<span class="ml-1">{m.usage_more()}</span>
		</p>
	</div>
	<table
		class="w-full table-fixed border-separate border-spacing-px sm:border-spacing-0.5"
		onpointerleave={(event) => event.pointerType === 'mouse' && (active = null)}
	>
		<caption class="sr-only">
			{caption}
		</caption>
		<thead>
			<tr class="text-xs text-muted-foreground">
				<th class="w-9 sm:w-24"><span class="sr-only">{m.usage_weekday_header()}</span></th>
				{#each HOURS as hour (hour)}
					<th scope="col" class="h-5 overflow-visible p-0 text-left font-normal whitespace-nowrap">
						<span class={hour % 6 === 0 ? '' : 'sr-only'}>
							{hour}<span class="max-sm:sr-only">:00</span>
						</span>
					</th>
				{/each}
			</tr>
		</thead>
		<tbody>
			{#each grid as day, weekday (weekday)}
				<tr>
					<th scope="row" class="p-0 text-left text-xs font-normal text-muted-foreground">
						<span class="max-sm:hidden">{weekdayName(weekday)}</span>
						<span class="sm:hidden" aria-hidden="true">{weekdayName(weekday, 'short')}</span>
					</th>
					{#each day as value, hour (hour)}
						<td
							class="h-6 rounded-[2px] p-0 sm:h-7 {active?.weekday === weekday &&
							active.hour === hour
								? 'outline-2 outline-foreground'
								: ''}"
							style:background-color={shade(highest > 0 ? value / highest : 0)}
							onpointerenter={() => (active = { weekday, hour })}
						>
							<span class="sr-only">{formatMetric(value, metric)}</span>
						</td>
					{/each}
				</tr>
			{/each}
		</tbody>
	</table>
	<p class="mt-3 text-xs text-muted-foreground">
		{short
			? m.usage_peak_zone_short({ zone: rhythm.timeZone })
			: m.usage_peak_zone({ zone: rhythm.timeZone })}
	</p>
{/if}
