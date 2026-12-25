<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { OTHERS_COLOR, seriesColours } from '#lib/features/usage/colors.ts';
	import { valueLabel, type UsageDimension } from '#lib/features/usage/group.ts';
	import { metricValue, type UsageMetric } from '#lib/features/usage/metric.ts';
	import type { GroupedSeries } from '#lib/features/usage/types.ts';

	// Pointing at an entry brings its bars forward; choosing it takes them out, which rescales
	// the axis and makes small series readable.
	let {
		series,
		dim,
		metric,
		onhighlight,
		hidden = $bindable([])
	}: {
		series: GroupedSeries[];
		dim: UsageDimension;
		metric: UsageMetric;
		/** the series pointed at, or null */
		onhighlight: (key: string | null) => void;
		hidden?: string[];
	} = $props();

	const colours = $derived(seriesColours(dim, series));
	const whole = $derived(series.reduce((sum, s) => sum + metricValue(s, metric), 0) || 1);
	function shareText(s: GroupedSeries): string {
		const share = metricValue(s, metric) / whole;
		return share > 0 && share < 0.01 ? '<1%' : `${Math.round(share * 100)}%`;
	}

	function toggle(key: string) {
		const off = hidden.includes(key);
		// the last one stays: an empty chart looks broken, not filtered
		if (!off && hidden.length >= series.length - 1) return;
		hidden = off ? hidden.filter((k) => k !== key) : [...hidden, key];
	}
</script>

<div class="mt-4 flex flex-wrap items-center gap-x-1 gap-y-0.5">
	<ul class="-ml-2 flex flex-wrap gap-x-1 gap-y-0.5" aria-label={m.usage_series_in_chart()}>
		{#each series as s (s.key)}
			{const off = $derived(hidden.includes(s.key))}
			{const color = $derived(colours.get(s.key) ?? OTHERS_COLOR)}
			<li class="min-w-0">
				<button
					type="button"
					aria-pressed={!off}
					onclick={() => toggle(s.key)}
					onpointerenter={() => onhighlight(off ? null : s.key)}
					onpointerleave={() => onhighlight(null)}
					onfocus={() => onhighlight(off ? null : s.key)}
					onblur={() => onhighlight(null)}
					class="flex min-h-8 max-w-full items-center gap-2 rounded-lg px-2 hover:bg-muted/60 pointer-coarse:min-h-11"
				>
					<span
						class="size-3 shrink-0 rounded-[4px] border-2"
						style:background-color={off ? 'transparent' : color}
						style:border-color={color}
						aria-hidden="true"
					></span>
					<span
						class="min-w-0 truncate font-medium {off ? 'text-muted-foreground line-through' : ''}"
					>
						{valueLabel(dim, s.key, s.label)}
					</span>
					<span class="text-muted-foreground tabular-nums">
						{shareText(s)}
					</span>
				</button>
			</li>
		{/each}
	</ul>
	{#if hidden.length}
		<Button variant="ghost" size="sm" onclick={() => (hidden = [])}>{m.usage_show_all()}</Button>
	{/if}
</div>
