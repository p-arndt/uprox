<script lang="ts">
	import { resolve } from '$app/paths';
	import { formatUsd } from '#lib/format.ts';
	import type { ShellBudget } from '#lib/server/shell.ts';
	import { cn } from '#lib/utils.js';

	let { budget }: { budget: ShellBudget | null } = $props();

	const pct = $derived(
		budget && budget.budgetUsd > 0 ? Math.min(100, (budget.spentUsd / budget.budgetUsd) * 100) : 0
	);
</script>

<!-- A row inside the account menu, so it stays compact: a label, figures and a hairline bar. -->
<div class="px-2 py-1.5">
	{#if budget}
		<div class="flex items-baseline justify-between gap-2">
			<span class="text-xs text-muted-foreground">
				Instance budget · {budget.window === 'monthly' ? 'this month' : 'today'}
			</span>
			<span class="mono-data text-[11px] text-foreground">
				{formatUsd(budget.spentUsd)} / {formatUsd(budget.budgetUsd)}
			</span>
		</div>
		<div
			class="mt-2 h-[3px] overflow-hidden rounded-full bg-muted"
			role="progressbar"
			aria-label="Instance budget used"
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={Math.round(pct)}
		>
			<div
				class={cn(
					'h-full rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none',
					budget.level === 'ok' ? 'bg-brand' : 'bg-warning'
				)}
				style="width: {pct}%"
			></div>
		</div>
	{:else}
		<p class="text-xs text-muted-foreground">No instance budget</p>
		<a
			href={resolve('app/settings')}
			class="mt-0.5 inline-block rounded-sm text-xs text-foreground underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
		>
			Set a budget
		</a>
	{/if}
</div>
