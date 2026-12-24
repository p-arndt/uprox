<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import { colorForSeries } from '$lib/features/usage/colors';
	import { valueLabel, type UsageDimension } from '$lib/features/usage/group';
	import { formatMetric, metricValue, type UsageMetric } from '$lib/features/usage/metric';
	import type { GroupedSeries } from '$lib/features/usage/types';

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

	function toggle(key: string) {
		const off = hidden.includes(key);
		// the last one stays: an empty chart looks broken, not filtered
		if (!off && hidden.length >= series.length - 1) return;
		hidden = off ? hidden.filter((k) => k !== key) : [...hidden, key];
	}
</script>

<div class="mt-4 flex flex-wrap items-center gap-x-1 gap-y-0.5">
	<ul class="-ml-1.5 flex flex-wrap gap-x-1 gap-y-0.5" aria-label="Series in the chart">
		{#each series as s, i (s.key)}
			{@const off = hidden.includes(s.key)}
			{@const color = colorForSeries(dim, s.key, i)}
			<li class="min-w-0">
				<button
					type="button"
					aria-pressed={!off}
					onclick={() => toggle(s.key)}
					onpointerenter={() => onhighlight(off ? null : s.key)}
					onpointerleave={() => onhighlight(null)}
					onfocus={() => onhighlight(off ? null : s.key)}
					onblur={() => onhighlight(null)}
					class="flex min-h-7 max-w-full items-center gap-2 rounded-md px-1.5 hover:bg-muted pointer-coarse:min-h-11"
				>
					<span
						class="size-2.5 shrink-0 rounded-[3px] border-2"
						style:background-color={off ? 'transparent' : color}
						style:border-color={color}
						aria-hidden="true"
					></span>
					<span class="min-w-0 truncate {off ? 'text-muted-foreground line-through' : ''}">
						{valueLabel(dim, s.key, s.label)}
					</span>
					<span class="text-muted-foreground tabular-nums">
						{formatMetric(metricValue(s, metric), metric)}
					</span>
				</button>
			</li>
		{/each}
	</ul>
	{#if hidden.length}
		<Button variant="ghost" size="sm" onclick={() => (hidden = [])}>Show all</Button>
	{/if}
</div>
