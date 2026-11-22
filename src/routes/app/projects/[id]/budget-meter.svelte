<script lang="ts">
	import { budgetLevel } from '#lib/features/budget/budget.ts';
	import { formatUsd } from '#lib/format.ts';

	let {
		label,
		spentUsd,
		budgetUsd,
		threshold
	}: {
		label: string;
		spentUsd: number;
		budgetUsd: number;
		/** fraction of the budget where the bar turns amber */
		threshold: number;
	} = $props();

	const fraction = $derived(budgetUsd > 0 ? spentUsd / budgetUsd : 0);
	const level = $derived(budgetLevel(fraction, threshold));
	const percent = $derived(Math.min(100, Math.round(fraction * 100)));

	const FILL: Record<string, string> = {
		ok: 'bg-success',
		warn: 'bg-warning',
		over: 'bg-destructive'
	};
</script>

<div class="space-y-2">
	<div class="flex items-baseline justify-between gap-3 text-sm">
		<span class="text-muted-foreground">{label}</span>
		<span class="mono-data whitespace-nowrap">
			<span class={level === 'over' ? 'font-semibold text-destructive' : 'font-medium'}>
				{formatUsd(spentUsd)}
			</span>
			<span class="text-muted-foreground">/ {formatUsd(budgetUsd)}</span>
		</span>
	</div>
	<div
		class="h-1.5 overflow-hidden rounded-full bg-muted"
		role="meter"
		aria-label="{label}: {percent}% used"
		aria-valuemin="0"
		aria-valuemax="100"
		aria-valuenow={percent}
	>
		<div class="h-full rounded-full {FILL[level]}" style="width: {Math.max(2, percent)}%"></div>
	</div>
</div>
