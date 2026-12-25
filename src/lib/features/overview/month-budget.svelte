<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { usageLevel } from '#lib/components/data/usage-level.ts';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { MonthSpend } from './overview.server';

	let { month }: { month: MonthSpend } = $props();

	const name = new Date().toLocaleDateString(getLocale(), { month: 'long', timeZone: 'UTC' });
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
			<span class="text-muted-foreground">{m.overview_spend_in_month({ month: name })}</span>
			<span class="font-medium tabular-nums">{dollars(month.spentUsd)}</span>
		</p>
	{:else}
		<p class="flex items-baseline justify-between">
			<span class="text-muted-foreground">{m.overview_month_budget({ month: name })}</span>
			<span class="font-medium tabular-nums {tone.text}">{level.percent}%</span>
		</p>
		<div class="mt-2 h-1.5 overflow-hidden rounded-full bg-border" aria-hidden="true">
			<div class="h-full rounded-full {tone.fill}" style:width="{level.fill * 100}%"></div>
		</div>
		<p class="mt-2 text-xs text-muted-foreground tabular-nums">
			{left > 0
				? m.overview_budget_progress_left({
						spent: dollars(month.spentUsd),
						budget: dollars(month.budgetUsd),
						left: dollars(left)
					})
				: m.overview_budget_progress_none({
						spent: dollars(month.spentUsd),
						budget: dollars(month.budgetUsd)
					})}
		</p>
	{/if}
</div>
