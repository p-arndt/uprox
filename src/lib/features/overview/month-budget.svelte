<script lang="ts">
	import { usageLevel } from '#lib/components/data/usage-level.ts';
	import type { MonthSpend } from './overview.server';

	let { month }: { month: MonthSpend } = $props();

	const name = new Date().toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
	const dollars = (value: number) =>
		value.toLocaleString('en-US', {
			style: 'currency',
			currency: 'USD',
			maximumFractionDigits: Math.abs(value) < 100 ? 2 : 0
		});
	const level = $derived(usageLevel(month.spentUsd, month.budgetUsd, month.warnAt));
	const TONES = {
		normal: { fill: 'bg-primary', text: '' },
		attention: { fill: 'bg-attention', text: 'text-attention-ink' },
		alarm: { fill: 'bg-alarm', text: 'text-alarm' }
	} as const;
	const tone = $derived(TONES[level.tone]);
	const left = $derived((month.budgetUsd ?? 0) - month.spentUsd);
</script>

<div class="w-56 max-sm:w-full">
	{#if month.budgetUsd === null}
		<p class="flex items-baseline justify-between">
			<span class="text-muted-foreground">Spend in {name}</span>
			<span class="font-medium tabular-nums">{dollars(month.spentUsd)}</span>
		</p>
	{:else}
		<p class="flex items-baseline justify-between">
			<span class="text-muted-foreground">{name} budget</span>
			<span class="font-medium tabular-nums {tone.text}">{level.percent}%</span>
		</p>
		<div class="mt-2 h-1.5 overflow-hidden rounded-full bg-border" aria-hidden="true">
			<div class="h-full rounded-full {tone.fill}" style:width="{level.fill * 100}%"></div>
		</div>
		<p class="mt-2 text-xs text-muted-foreground tabular-nums">
			{dollars(month.spentUsd)} of {dollars(month.budgetUsd)}, {left > 0
				? `${dollars(left)} left`
				: 'nothing left'}
		</p>
	{/if}
</div>
