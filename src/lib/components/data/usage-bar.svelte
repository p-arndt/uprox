<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { formatUsd } from '#lib/format.ts';
	import { usageLevel } from './usage-level';

	let {
		used,
		limit,
		label,
		warnAt = 0.8,
		format = formatUsd,
		compact = false,
		asShare = false
	}: {
		used: number;
		/** null: no limit is set */
		limit: number | null;
		/** what is measured, e.g. "Monthly budget" */
		label: string;
		/** share of the limit from which the bar asks for attention */
		warnAt?: number;
		format?: (value: number) => string;
		/** figures and bar only, for table cells */
		compact?: boolean;
		/** the percentage instead of the amount, where that already stands beside the bar */
		asShare?: boolean;
	} = $props();

	const level = $derived(usageLevel(used, limit, warnAt));
	const TONES = {
		normal: { fill: 'bg-primary', text: 'text-muted-foreground' },
		attention: { fill: 'bg-attention', text: 'text-attention-ink' },
		alarm: { fill: 'bg-alarm', text: 'text-alarm' }
	} as const;
	const tone = $derived(TONES[level.tone]);
	const state = $derived(
		level.tone === 'alarm'
			? m.usage_bar_limit_reached()
			: level.tone === 'attention'
				? m.usage_bar_close_to_limit()
				: null
	);
</script>

<div class="w-full min-w-0">
	<div class="flex flex-wrap items-baseline justify-between gap-x-4">
		{#if !compact}<span class="font-medium">{label}</span>{/if}
		<span class="tabular-nums {compact ? 'text-xs' : ''}">
			{asShare && limit !== null ? `${level.percent}%` : format(used)}
			<span class="text-muted-foreground">
				{limit === null
					? compact
						? m.usage_bar_no_limit()
						: m.usage_bar_used_no_limit()
					: m.usage_bar_of({ limit: format(limit) })}
			</span>
		</span>
	</div>
	{#if limit !== null}
		<!-- Past the limit the scale grows, and a gap marks where the limit was. -->
		<div
			class="relative mt-1.5 overflow-hidden rounded-full bg-border {compact ? 'h-1' : 'h-1.5'}"
			role="meter"
			aria-label={label}
			aria-valuemin={0}
			aria-valuemax={limit}
			aria-valuenow={Math.min(used, limit)}
			aria-valuetext={m.usage_bar_value_text({
				used: format(used),
				limit: format(limit),
				percent: level.percent
			})}
		>
			<div class="h-full rounded-full {tone.fill}" style:width="{level.fill * 100}%"></div>
			{#if level.limitMark < 1}
				<div
					class="absolute inset-y-0 w-0.5 bg-background"
					style:left="{level.limitMark * 100}%"
				></div>
			{/if}
		</div>
		{#if !compact}
			<p class="mt-1 flex justify-between gap-4 text-xs {tone.text}">
				<span class="tabular-nums">{level.percent}%</span>
				{#if state}<span>{state}</span>{/if}
			</p>
		{/if}
	{/if}
</div>
