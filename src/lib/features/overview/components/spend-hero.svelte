<script lang="ts">
	import type { SpendTile } from '#lib/features/overview/types.ts';
	import { formatPct, formatUsd } from '#lib/format.ts';
	import DeltaPill from '#lib/components/data/delta-pill.svelte';
	import TileHead from './tile-head.svelte';
	import TrendingUp from '@lucide/svelte/icons/trending-up';

	let { spend, class: className = '' }: { spend: SpendTile; class?: string } = $props();

	const DAY_MS = 86_400_000;
	// Drawn in viewBox units and scaled to the tile width. Text sizes are chosen
	// for the desktop width; the labels shrink with the chart on narrow screens.
	const W = 520;
	const H = 200;
	const PAD_L = 6;
	const PAD_R = 6;
	const PAD_T = 14;
	const PAD_B = 26;

	const monthStartMs = $derived(Date.parse(`${spend.monthStart}T00:00:00Z`));
	const monthEndMs = $derived(Date.parse(`${spend.monthEnd}T00:00:00Z`));
	const daysInMonth = $derived(Math.max(2, Math.round((monthEndMs - monthStartMs) / DAY_MS)));

	const budget = $derived(spend.budgetUsd && spend.budgetUsd > 0 ? spend.budgetUsd : null);
	const mtd = $derived(spend.monthToDateUsd);
	const forecast = $derived(spend.forecastUsd);
	// Headroom above the largest value so the budget line never sits on the top edge.
	const yMax = $derived(Math.max(1, forecast, mtd, budget ?? 0) * 1.08);

	function xOf(day: number): number {
		return PAD_L + ((day - 1) / (daysInMonth - 1)) * (W - PAD_L - PAD_R);
	}
	function yOf(usd: number): number {
		return PAD_T + (1 - usd / yMax) * (H - PAD_T - PAD_B);
	}
	function dayOfMonth(day: string): number {
		return Number(day.slice(8, 10));
	}
	function shortDay(ms: number): string {
		return new Date(ms).toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			timeZone: 'UTC'
		});
	}

	const baseY = $derived(yOf(0));
	const actual = $derived(
		spend.series.map((p) => ({ x: xOf(dayOfMonth(p.day)), y: yOf(p.cumulativeUsd) }))
	);
	const first = $derived(actual[0]);
	const today = $derived(actual.at(-1));
	const actualPath = $derived(
		actual.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
	);
	const areaPath = $derived(
		first && today
			? `${actualPath} L${today.x.toFixed(1)} ${baseY.toFixed(1)} L${first.x.toFixed(1)} ${baseY.toFixed(1)} Z`
			: ''
	);

	// Forecast runs from today's point to the projected month-end total.
	const forecastPath = $derived.by(() => {
		const from = today ?? { x: xOf(1), y: yOf(0) };
		return `M${from.x.toFixed(1)} ${from.y.toFixed(1)} L${xOf(daysInMonth).toFixed(1)} ${yOf(forecast).toFixed(1)}`;
	});
	const pacePath = $derived(
		budget === null
			? ''
			: `M${xOf(1).toFixed(1)} ${baseY.toFixed(1)} L${xOf(daysInMonth).toFixed(1)} ${yOf(budget).toFixed(1)}`
	);
	const budgetY = $derived(budget === null ? 0 : yOf(budget));

	const gridLines = $derived(
		[0.25, 0.5, 0.75].map((f) => {
			const y = yOf(yMax * f).toFixed(1);
			return `M${xOf(1).toFixed(1)} ${y} L${xOf(daysInMonth).toFixed(1)} ${y}`;
		})
	);

	const ticks = $derived.by(() => {
		const days = [1, 8, 15, 22];
		// Only label the last day when it does not crowd the 22nd.
		if (daysInMonth - 22 >= 5) days.push(daysInMonth);
		return days.map((d) => ({
			x: xOf(d),
			label: shortDay(monthStartMs + (d - 1) * DAY_MS),
			anchor: d === 1 ? 'start' : d === daysInMonth ? 'end' : 'middle'
		}));
	});

	const delta = $derived(
		spend.previousPeriodUsd > 0
			? ((mtd - spend.previousPeriodUsd) / spend.previousPeriodUsd) * 100
			: null
	);
	const endLabel = $derived(shortDay(monthEndMs));
	const budgetShare = $derived(budget === null ? null : Math.round((forecast / budget) * 100));
</script>

<article class="flex h-full min-w-0 flex-col gap-5 tile p-5 {className}">
	<TileHead title="Spend this month" icon={TrendingUp} />

	<div>
		<p class="font-display text-4xl display-type tabular-nums sm:text-5xl lg:text-6xl">
			{formatUsd(mtd)}
		</p>
		<div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
			<DeltaPill value={delta} tone="cost" />
			<span>vs same period last month</span>
			{#if budget !== null}
				<span class="tabular-nums">Budget {formatUsd(budget)}</span>
			{/if}
		</div>
	</div>

	<svg
		viewBox="0 0 {W} {H}"
		class="h-auto w-full min-w-0 overflow-visible"
		role="img"
		aria-label="Spend this month against budget pace, with forecast to {endLabel}"
	>
		<defs>
			<linearGradient id="spend-fill" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" style="stop-color: var(--brand-strong); stop-opacity: 0.28" />
				<stop offset="1" style="stop-color: var(--brand-strong); stop-opacity: 0" />
			</linearGradient>
		</defs>

		{#each gridLines as d (d)}
			<path {d} fill="none" class="stroke-border" stroke-width="1" />
		{/each}

		{#if budget !== null}
			<path
				d={pacePath}
				fill="none"
				class="stroke-muted-foreground"
				stroke-width="1.5"
				stroke-dasharray="4 4"
				vector-effect="non-scaling-stroke"
			/>
			<path
				d="M{xOf(1)} {budgetY} L{xOf(daysInMonth)} {budgetY}"
				fill="none"
				class="stroke-foreground/50"
				stroke-width="1"
				vector-effect="non-scaling-stroke"
			/>
			<text x={xOf(1)} y={budgetY - 6} class="fill-foreground/70 text-[12px] font-medium"
				>Budget {formatUsd(budget)}</text
			>
		{/if}

		<path d={areaPath} fill="url(#spend-fill)" />
		<path
			d={forecastPath}
			fill="none"
			style="stroke: var(--brand-strong); stroke-opacity: 0.7"
			stroke-width="2"
			stroke-dasharray="2 4"
			stroke-linecap="round"
			vector-effect="non-scaling-stroke"
		/>
		<path
			d={actualPath}
			fill="none"
			style="stroke: var(--brand-strong)"
			stroke-width="2.5"
			stroke-linejoin="round"
			stroke-linecap="round"
			vector-effect="non-scaling-stroke"
		/>
		{#if today}
			<circle cx={today.x} cy={today.y} r="4.5" style="fill: var(--brand-strong)" />
		{/if}

		{#each ticks as t (t.label)}
			<text
				x={t.x}
				y={H - 6}
				text-anchor={t.anchor}
				class="fill-muted-foreground text-[12px] tabular-nums">{t.label}</text
			>
		{/each}
	</svg>

	<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
		<p class="text-muted-foreground">
			Forecast <span class="font-medium text-foreground tabular-nums">{formatUsd(forecast)}</span>
			by {endLabel}{#if budgetShare !== null}
				· <span class="font-medium text-foreground tabular-nums"
					>{formatPct(budgetShare / 100, 0)}</span
				>
				of budget{/if}
		</p>
		<ul class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
			<li class="inline-flex items-center gap-1.5">
				<span class="h-0.5 w-4 rounded-full" style="background: var(--brand-strong)"></span>Actual
			</li>
			{#if budget !== null}
				<li class="inline-flex items-center gap-1.5">
					<span class="w-4 border-t border-dashed border-muted-foreground"></span>Budget pace
				</li>
			{/if}
			<li class="inline-flex items-center gap-1.5">
				<span class="w-4 border-t-2 border-dotted" style="border-color: var(--brand-strong)"
				></span>Forecast
			</li>
		</ul>
	</div>
</article>
