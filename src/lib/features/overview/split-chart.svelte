<script lang="ts" module>
	export interface Part {
		key: string;
		name: string;
		colour: string;
		values: number[];
	}
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { METRICS, metricLabel, total, type Metric } from './usage-cells';
	import { axisLabel } from '#lib/features/usage/chart-math.ts';
	import { formatWindow } from '#lib/features/usage/date-range.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import FigureSwitch, { type Figure } from '#lib/components/data/figure-switch.svelte';

	// The figures and the bars they are made of. Pointing at a bar turns them into that day's.
	let {
		metric = $bindable(),
		totals,
		period,
		comparison,
		about,
		others,
		pinned,
		dates,
		parts,
		focus,
		mark,
		isRest,
		aside,
		controls,
		onFocus,
		onPin
	}: {
		metric: Metric;
		/** every metric over time: of everything, and of what is selected */
		totals: Record<Metric, { whole: number[]; shown: number[]; before: number }>;
		/** what the figures cover while no bar is pointed at, e.g. "Last 30 days" */
		period: string;
		/** what the changes are measured against */
		comparison: string;
		/** names what the figures are limited to, if anything */
		about: Snippet | null;
		/** the names in the legend of the other split, whose room is kept free */
		others: string[];
		/** the part that stays lit after a click */
		pinned: string | null;
		dates: Date[];
		/** drawn from the bottom up */
		parts: Part[];
		/** the part that stays lit */
		focus: string | null;
		mark: Snippet<[string]>;
		/** a part that stands for several things and cannot be chosen */
		isRest: (key: string) => boolean;
		aside: Snippet;
		controls: Snippet;
		/** a part is pointed at in the legend, or no longer */
		onFocus: (key: string | null) => void;
		onPin: (key: string) => void;
	} = $props();

	const HEIGHT = 240;
	const TOOLTIP = 248;

	let width = $state(0);
	let active = $state<number | null>(null);
	const last = $derived(dates.length - 1);
	const sums = $derived(dates.map((_, i) => total(parts.map((part) => part.values[i]!))));
	const whole = $derived(total(sums) || 1);

	const top = $derived.by(() => {
		const peak = Math.max(...sums) || 1;
		const unit = 10 ** Math.floor(Math.log10(peak));
		return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].find((n) => n * unit >= peak)! * unit;
	});

	const money = (value: number) =>
		value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
	const write = (value: number, of: Metric) =>
		of === 'Spend' ? money(value) : Math.round(value).toLocaleString('en-US');
	const format = (value: number) => write(value, metric);

	const figures = $derived(
		METRICS.map((of): Figure<Metric> => {
			const { shown: values, before } = totals[of];
			const change = before ? total(values) / before - 1 : 0;
			return {
				key: of,
				label: metricLabel(of),
				value: write(active === null ? total(values) : values[active]!, of),
				widest: write(total(totals[of].whole), of),
				change: before ? `${change < 0 ? '−' : '+'}${Math.round(Math.abs(change) * 100)}%` : '',
				worrying: of === 'Failed' && change > 0.5
			};
		})
	);

	const hourly = $derived(dates[1]!.getTime() - dates[0]!.getTime() < 86_400_000);
	const day = (date: Date) =>
		date.toLocaleDateString(getLocale(), { month: 'short', day: 'numeric', timeZone: 'UTC' });
	const moment = (date: Date) =>
		date.toLocaleString(getLocale(), {
			weekday: 'long',
			month: 'long',
			day: 'numeric',
			timeZone: 'UTC',
			...(hourly
				? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' }
				: {})
		});
	const scale = (value: number) =>
		axisLabel(value, metric === 'Spend' ? 'cost' : 'requests', top / 2);

	/** The last bucket is part of the window, so it ends where the next one would start. */
	const shownDates = $derived.by(() => {
		const bucket = dates.length > 1 ? dates[1]!.getTime() - dates[0]!.getTime() : 0;
		return formatWindow(
			dates[0]!.toISOString(),
			new Date(dates[last]!.getTime() + bucket).toISOString()
		);
	});
	/** Every day begins with its label; of many days about five have one, counted from today. */
	const ticks = $derived.by(() => {
		const all = dates.map((_, i) => i);
		if (hourly) return all.filter((i) => dates[i]!.getUTCHours() === 0);
		const step = Math.max(1, Math.round(dates.length / 5));
		return all.filter((i) => (last - i) % step === 0).reverse();
	});
	const slot = $derived(width / dates.length);
	const gap = $derived(Math.max(1, Math.min(6, slot * 0.18)));
	const tooltipLeft = $derived.by(() => {
		if (active === null) return 0;
		const right = (active + 1) * slot + 10;
		return right + TOOLTIP <= width ? right : Math.max(0, active * slot - 10 - TOOLTIP);
	});

	function onpointermove(event: PointerEvent & { currentTarget: HTMLElement }) {
		const offset = event.clientX - event.currentTarget.getBoundingClientRect().left;
		active = Math.min(last, Math.max(0, Math.floor(offset / slot)));
	}
	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') active = null;
		const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
		if (!step) return;
		event.preventDefault();
		active = Math.min(last, Math.max(0, (active ?? (step > 0 ? -1 : last + 1)) + step));
	}
</script>

<section aria-label={metricLabel(metric)}>
	<!-- One line of fixed height, so that a mark in it cannot push the page down. -->
	<p class="flex h-7 items-center gap-2.5 text-base" aria-live="polite">
		<span class="shrink-0 font-medium">
			{active === null ? period : moment(dates[active]!)}
		</span>
		{#if about}
			{@render about()}
		{:else if active === null}
			<span class="truncate text-muted-foreground">
				{shownDates}<span class="max-sm:hidden">
					, {comparison}
				</span>
			</span>
		{/if}
		{#if active !== null}
			<span class="sr-only">
				{m.overview_figure_sr({
					metric: metricLabel(metric),
					value: figures.find((f) => f.key === metric)?.value ?? ''
				})}
			</span>
		{/if}
	</p>
	<div class="mt-6 flex flex-wrap items-end justify-between gap-x-10 gap-y-7">
		<FigureSwitch
			selected={metric}
			{figures}
			comparable={active === null}
			onchange={(key) => (metric = key)}
		/>
		{@render aside()}
	</div>

	<div class="mt-8 mb-6">{@render controls()}</div>

	<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
	<div
		bind:clientWidth={width}
		role="group"
		aria-label={m.overview_chart_label({ metric: metricLabel(metric) })}
		tabindex="0"
		class="relative mr-11 touch-pan-y rounded-sm border-b"
		style:height="{HEIGHT}px"
		{onpointermove}
		onpointerdown={onpointermove}
		{onkeydown}
		onpointerleave={(event) => {
			if (event.pointerType === 'mouse') active = null;
		}}
		onblur={() => (active = null)}
	>
		{#each [1, 0.5] as level (level)}
			<div
				class="absolute inset-x-0 border-t border-dashed"
				style:bottom="{level * 100}%"
				aria-hidden="true"
			>
				<span class="absolute -top-2 -right-11 text-xs text-muted-foreground tabular-nums">
					{scale(top * level)}
				</span>
			</div>
		{/each}

		<div class="absolute inset-0 flex" aria-hidden="true">
			{#each dates as date, i (date.getTime())}
				<div
					class="flex h-full min-w-0 flex-1 flex-col-reverse transition-opacity duration-100 {active ===
						null || active === i
						? ''
						: 'opacity-45'}"
					style:padding-inline="{gap / 2}px"
				>
					{#each parts as part (part.key)}
						<div
							class="relative shrink-0 transition-[height,opacity] duration-200 {focus === null ||
							focus === part.key
								? ''
								: 'opacity-20'}"
							style:height="{(part.values[i]! / top) * 100}%"
						>
							<!-- The gap is taken from the segment, so that the height stays true. -->
							<div
								class="absolute inset-x-0 top-[min(2px,25%)] bottom-0 rounded-[3px]"
								style:background={part.colour}
							></div>
						</div>
					{/each}
				</div>
			{/each}
		</div>

		{#if active !== null}
			<div
				class="pointer-events-none absolute -top-2 z-10 rounded-xl bg-popover p-3 shadow-lg ring-1 ring-foreground/10"
				style:left="{tooltipLeft}px"
				style:width="{TOOLTIP}px"
			>
				<p class="mb-2 flex justify-between gap-3 px-0.5">
					<span class="text-muted-foreground">{day(dates[active]!)}</span>
					<span class="font-semibold tabular-nums">{format(sums[active]!)}</span>
				</p>
				<ul class="grid gap-1.5">
					{#each parts as part (part.key)}
						{#if part.values[active]}
							<li
								class="flex items-center gap-2 {focus === null || focus === part.key
									? ''
									: 'opacity-45'}"
							>
								<span class="h-5 w-1 rounded-full" style:background={part.colour}></span>
								{@render mark(part.key)}
								<span class="min-w-0 flex-1 truncate">{part.name}</span>
								<span class="tabular-nums">{format(part.values[active]!)}</span>
							</li>
						{/if}
					{/each}
				</ul>
			</div>
		{/if}
	</div>
	<div class="relative mr-11 h-7 text-xs text-muted-foreground" aria-hidden="true">
		{#each ticks as index, i (index)}
			<span
				class="absolute top-2 -translate-x-1/2 whitespace-nowrap {i % 2 ? 'max-sm:hidden' : ''}"
				style:left="{((index + 0.5) / dates.length) * 100}%"
			>
				{day(dates[index]!)}
			</span>
		{/each}
	</div>

	<div class="-mx-2 mt-3 grid">
		<ul
			aria-label={m.overview_legend()}
			class="col-start-1 row-start-1 flex flex-wrap content-start gap-y-0.5"
		>
			{#each parts as part (part.key)}
				{const share = $derived(total(part.values) / whole)}
				<li>
					<button
						type="button"
						aria-pressed={pinned === part.key}
						disabled={isRest(part.key)}
						onclick={() => onPin(part.key)}
						onpointerenter={(event) => {
							if (event.pointerType === 'mouse') onFocus(part.key);
						}}
						onpointerleave={() => onFocus(null)}
						class="flex h-8 items-center gap-2 rounded-lg px-2 transition-opacity duration-100 hover:bg-muted/60 pointer-coarse:h-11 {focus ===
							null || focus === part.key
							? ''
							: 'opacity-45'}"
					>
						<span class="size-3 rounded-[4px]" style:background={part.colour} aria-hidden="true"
						></span>
						<span class="font-medium">{part.name}</span>
						<span class="min-w-[1.6rem] text-muted-foreground tabular-nums">
							{share > 0 && share < 0.01 ? '<1' : Math.round(share * 100)}%
						</span>
					</button>
				</li>
			{/each}
		</ul>
		<!-- Keeps the room of the other legend: it can take more lines than this one. -->
		<div class="invisible col-start-1 row-start-1 flex flex-wrap gap-y-0.5" aria-hidden="true">
			{#each others as name (name)}
				<span class="flex h-8 items-center gap-2 px-2 pointer-coarse:h-11">
					<span class="size-3"></span>
					<span class="font-medium">{name}</span>
					<span class="min-w-[1.6rem] tabular-nums">00%</span>
				</span>
			{/each}
		</div>
	</div>
</section>
