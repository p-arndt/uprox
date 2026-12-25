<script lang="ts">
	import { page } from '$app/state';
	import ProjectMark from '#lib/components/brand/project-mark.svelte';
	import RelativeTime from '#lib/components/data/relative-time.svelte';
	import UsageBar from '#lib/components/data/usage-bar.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import {
		budgetReset,
		budgetRows,
		type BudgetRow,
		type BudgetStatus
	} from '#lib/features/budget/budget.ts';
	import { formatUsdFixed } from '#lib/format.ts';
	import { levelName } from '#lib/features/limits/limit-text.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { aroundSlot, SLOT } from '#lib/i18n.ts';

	// Renders nothing while no budget is set.
	let {
		statuses,
		threshold
	}: {
		statuses: BudgetStatus[];
		/** 0-1, from which share a bar asks for attention */
		threshold?: number;
	} = $props();

	const SHOWN = 6;
	const rows = $derived(budgetRows(statuses).sort((a, b) => b.fraction - a.fraction));
	const nameOf = (row: BudgetRow) =>
		row.window === 'daily'
			? m.budget_row_daily({ name: levelName(row.scope, row.name, page.data.showTeams !== false) })
			: m.budget_row_monthly({
					name: levelName(row.scope, row.name, page.data.showTeams !== false)
				});
	const [resetBefore, resetAfter] = aroundSlot(m.budget_monthly_reset({ when: SLOT }));
	let all = $state(false);
	const id = $props.id();
</script>

{#if rows.length}
	<section aria-labelledby={id}>
		<h2 {id} class="text-lg font-semibold tracking-tight">{m.budget_title()}</h2>
		<p class="mt-1 text-muted-foreground">
			{m.budget_spend_note()}
			{#if rows.some((row) => row.window === 'monthly')}
				{resetBefore}<RelativeTime value={budgetReset('monthly')} />{resetAfter}
			{/if}
		</p>
		<ul class="mt-4 grid gap-x-14 gap-y-6 lg:grid-cols-2">
			{#each all ? rows : rows.slice(0, SHOWN) as row (row.key)}
				<li class="flex min-w-0 items-center gap-3.5">
					{#if row.scope === 'project'}<ProjectMark name={row.name} class="size-10" />{/if}
					<UsageBar
						label={nameOf(row)}
						used={row.spentUsd}
						limit={row.budgetUsd}
						warnAt={threshold}
						format={formatUsdFixed}
					/>
				</li>
			{/each}
		</ul>
		{#if rows.length > SHOWN}
			<Button variant="ghost" size="sm" class="mt-4 -ml-3" onclick={() => (all = !all)}>
				{all ? m.budget_show_fewer() : m.budget_show_all({ count: rows.length })}
			</Button>
		{/if}
	</section>
{/if}
