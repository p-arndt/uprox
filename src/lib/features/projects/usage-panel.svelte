<script lang="ts">
	import { resolve } from '$app/paths';
	import type { BudgetStatus } from '#lib/features/budget/budget.ts';
	import UsageWorkbench from '#lib/features/usage/components/usage-workbench.svelte';
	import {
		NULL_VALUE,
		OTHERS_KEY,
		valueLabel,
		type UsageDimension
	} from '#lib/features/usage/group.ts';
	import type { DimensionUsageRow, Streamed, UsageAnalysis } from '#lib/features/usage/types.ts';
	import { createUsageView } from '#lib/features/usage/view.svelte.ts';

	// The usage workbench on the page of one project or token.
	let {
		usage,
		basePath
	}: {
		usage: {
			analysis: UsageAnalysis;
			budgets: Promise<Streamed<BudgetStatus[]>>;
			budgetThreshold: number;
		};
		/** resolved path of the page */
		basePath: string;
	} = $props();

	const view = createUsageView({ data: () => usage.analysis, basePath: () => basePath });
</script>

{#snippet rowLabel(row: DimensionUsageRow, dim: UsageDimension)}
	{#if dim === 'token' && row.key !== NULL_VALUE && row.key !== OTHERS_KEY}
		<a
			href={resolve('/app/tokens/[id]', { id: row.key })}
			class="truncate font-medium underline-offset-4 hover:underline"
			title={valueLabel(dim, row.key, row.label)}
		>
			{valueLabel(dim, row.key, row.label)}
		</a>
	{:else}
		<span class="truncate font-medium" title={valueLabel(dim, row.key, row.label)}>
			{valueLabel(dim, row.key, row.label)}
		</span>
	{/if}
{/snippet}

<div class="grid min-w-0 gap-8">
	<UsageWorkbench
		analysis={usage.analysis}
		{view}
		{rowLabel}
		budgets={usage.budgets}
		budgetThreshold={usage.budgetThreshold}
	/>
</div>
