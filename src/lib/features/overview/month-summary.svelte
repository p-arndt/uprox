<script lang="ts">
	import { resolve } from '$app/paths';
	import Delta from '$lib/components/data/delta.svelte';
	import TrendChart from '$lib/components/data/trend-chart.svelte';
	import { formatCount, formatUsd } from '$lib/format';
	import { dayLabel } from './month';
	import type { MonthFigures } from './overview.server';

	let { figures }: { figures: MonthFigures } = $props();

	const points = $derived(
		figures.days.map((d) => ({ label: dayLabel(d.bucket), value: d.costUsd }))
	);
	const requests = resolve('/app/requests');
	const LINK = 'underline decoration-border underline-offset-4 hover:decoration-current';
</script>

{#snippet figure(label: string, value: number, href?: string)}
	<div>
		<dt class="text-muted-foreground">{label}</dt>
		<dd class="text-xl font-medium tracking-tight tabular-nums">
			{#if href && value > 0}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
				<a {href} class={LINK}>{formatCount(value)}</a>
			{:else}
				{formatCount(value)}
			{/if}
		</dd>
	</div>
{/snippet}

<div class="grid gap-7">
	<dl class="flex flex-wrap items-end justify-between gap-x-12 gap-y-5">
		<div class="max-sm:basis-full">
			<dt class="text-muted-foreground">Spend this month</dt>
			<dd class="text-3xl font-semibold tracking-tight tabular-nums">
				{formatUsd(figures.spendUsd)}
			</dd>
			<dd class="mt-0.5 text-xs text-muted-foreground">
				{#if figures.change === null}
					No spend in the same days last month
				{:else}
					<Delta value={figures.change} tone="cost" />
					<span class="ml-0.5">against the same days last month</span>
				{/if}
			</dd>
		</div>
		<div class="flex flex-wrap gap-x-10 gap-y-4 sm:pb-[1.125rem]">
			{@render figure('Requests', figures.requests)}
			{@render figure('Failed', figures.failed, `${requests}?status=error&range=30d`)}
			{@render figure('Refused', figures.refused, `${requests}?status=denied&range=30d`)}
		</div>
	</dl>
	<!-- Early in the month a few days would otherwise become bars as wide as the page. -->
	<div style:max-width="max(16rem, {points.length * 4}rem)">
		<TrendChart label="Spend per day" {points} format={formatUsd} />
	</div>
</div>
