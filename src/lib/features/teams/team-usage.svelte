<script lang="ts">
	import { resolve } from '$app/paths';
	import type { BudgetStatus } from '#lib/features/budget/budget.ts';
	import UsageWorkbench from '#lib/features/usage/components/usage-workbench.svelte';
	import type { Streamed, UsageAnalysis } from '#lib/features/usage/types.ts';
	import { createUsageView } from '#lib/features/usage/view.svelte.ts';

	let {
		teamId,
		analysis,
		budgets,
		budgetThreshold
	}: {
		teamId: string;
		analysis: UsageAnalysis;
		budgets: Promise<Streamed<BudgetStatus[]>>;
		budgetThreshold: number;
	} = $props();

	const view = createUsageView({
		data: () => analysis,
		basePath: () => resolve('/app/teams/[id]', { id: teamId })
	});
</script>

<UsageWorkbench {analysis} {view} requestScope={{ teamId }} {budgets} {budgetThreshold} />
