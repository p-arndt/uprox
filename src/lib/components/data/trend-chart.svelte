<script lang="ts" module>
	export interface TrendPoint {
		/** written out, e.g. "Dec 12" */
		label: string;
		value: number;
	}
</script>

<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	// One measure over time. For several series, use the charts of the usage page.
	let {
		label,
		points,
		format
	}: {
		/** what is drawn, e.g. "Spend per day" */
		label: string;
		points: TrendPoint[];
		format: (value: number) => string;
	} = $props();

	let active = $state<number | null>(null);
	const peak = $derived(Math.max(0, ...points.map((p) => p.value)));
	const shown = $derived(active === null ? null : points[active]);

	function onkeydown(event: KeyboardEvent) {
		const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
		if (!step || points.length === 0) return;
		event.preventDefault();
		const from = active ?? (step > 0 ? -1 : points.length);
		active = Math.min(points.length - 1, Math.max(0, from + step));
	}
</script>

<figure>
	<figcaption class="mb-3 flex justify-between gap-4 text-muted-foreground">
		<span>{label}</span>
		<span class="tabular-nums" aria-live="polite">
			{#if shown}
				{shown.label} <span class="ml-1 font-medium text-foreground">{format(shown.value)}</span>
			{:else}
				{m.trend_chart_peak({ value: format(peak) })}
			{/if}
		</span>
	</figcaption>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
	<div
		role="group"
		aria-label={m.trend_chart_read_keys({ label })}
		tabindex="0"
		class="flex h-36 items-stretch rounded-sm border-b"
		{onkeydown}
		onpointerleave={() => (active = null)}
		onblur={() => (active = null)}
	>
		{#each points as point, i (point.label)}
			<div
				class="flex min-w-0 flex-1 items-end px-px sm:px-1"
				aria-hidden="true"
				onpointerenter={() => (active = i)}
			>
				<div
					class="w-full rounded-t-[4px] bg-series-1 transition-opacity duration-100 {active ===
						null || active === i
						? ''
						: 'opacity-35'}"
					style:height="{peak > 0 ? (point.value / peak) * 100 : 0}%"
				></div>
			</div>
		{/each}
	</div>
	{#if points.length > 1}
		<div class="mt-1.5 flex justify-between text-xs text-muted-foreground tabular-nums">
			<span>{points[0]?.label}</span>
			<span>{points.at(-1)?.label}</span>
		</div>
	{/if}
</figure>
