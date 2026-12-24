<script lang="ts">
	import { page } from '$app/state';
	import RelativeTime from '$lib/components/data/relative-time.svelte';
	import UsageBar from '$lib/components/data/usage-bar.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import {
		budgetReset,
		budgetRows,
		type BudgetRow,
		type BudgetStatus
	} from '$lib/features/budget/budget';
	import { levelName } from '$lib/features/limits/limit-text';

	// Renders nothing while no budget is set.
	let {
		statuses,
		threshold
	}: {
		statuses: BudgetStatus[];
		/** 0-1, from which share a bar asks for attention */
		threshold?: number;
	} = $props();

	const SHOWN = 5;
	const rows = $derived(budgetRows(statuses).sort((a, b) => b.fraction - a.fraction));
	const nameOf = (row: BudgetRow) =>
		`${levelName(row.scope, row.name, page.data.showTeams !== false)}, ${row.window}`;
	let all = $state(false);
	const id = $props.id();
</script>

{#if rows.length}
	<section aria-labelledby={id}>
		<h2 {id} class="text-base font-semibold">Budgets</h2>
		<p class="mt-1 text-muted-foreground">
			Spend in the current UTC day or month, whatever range is selected.
		</p>
		<ul class="mt-3">
			{#each all ? rows : rows.slice(0, SHOWN) as row (row.key)}
				<li
					class="grid items-center gap-x-8 gap-y-1 border-b py-2.5 first:border-t sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_10rem]"
				>
					<span class="min-w-0 truncate font-medium" title={nameOf(row)}>{nameOf(row)}</span>
					<UsageBar
						compact
						label={nameOf(row)}
						used={row.spentUsd}
						limit={row.budgetUsd}
						warnAt={threshold}
					/>
					<span class="text-xs text-muted-foreground sm:text-right">
						{#if row.fraction >= 1}
							<span class="text-alarm">Used up,</span> resets
						{:else}
							Resets
						{/if}
						<RelativeTime value={budgetReset(row.window)} />
					</span>
				</li>
			{/each}
		</ul>
		{#if rows.length > SHOWN}
			<Button variant="ghost" size="sm" class="mt-2 -ml-3" onclick={() => (all = !all)}>
				{all ? 'Show fewer' : `Show all ${rows.length} budgets`}
			</Button>
		{/if}
	</section>
{/if}
