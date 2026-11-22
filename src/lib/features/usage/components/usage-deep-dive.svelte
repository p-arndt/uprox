<script lang="ts">
	import type { Snippet } from 'svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import UsageDetailTable from '#lib/features/usage/components/usage-detail-table.svelte';
	import UsageMovers from '#lib/features/usage/components/usage-movers.svelte';
	import UsageDonutRow from '#lib/features/usage/components/usage-donut-row.svelte';
	import UsageModelEfficiency from '#lib/features/usage/components/usage-model-efficiency.svelte';
	import UsageTokenMeters from '#lib/features/usage/components/usage-token-meters.svelte';
	import UsageStreamedPanel from '#lib/features/usage/components/usage-streamed-panel.svelte';
	import BudgetSchedule from '#lib/features/budget/components/budget-schedule.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { dimensionLabel, type UsageDimension } from '#lib/features/usage/group.ts';
	import { latest, type UsageView } from '#lib/features/usage/view.svelte.ts';
	import { USAGE_TABS, type UsageTab } from '#lib/features/usage/tabs.ts';
	import type { BudgetScheduleRow } from '#lib/features/budget/schedule.ts';
	import type { DimensionUsageRow, Streamed, UsageAnalysis } from '#lib/features/usage/types.ts';

	// Everything below the chart, behind one tab bar. The tabs are alternative
	// answers to the same question — "break this window down for me" — so the
	// reader picks one rather than scrolling past four. The open tab is URL state
	// (`?tab=`). Budgets is offered only where the page has budgets to show.

	let {
		analysis,
		view,
		comparedWith,
		rowLabel,
		budgetRows,
		budgetThreshold
	}: {
		analysis: UsageAnalysis;
		view: UsageView;
		/** the previous window's exact dates, which "What changed" measures against */
		comparedWith: string;
		rowLabel?: Snippet<[DimensionUsageRow, UsageDimension]>;
		/** the budgets in scope, one row per window; omit to leave the Budgets tab out */
		budgetRows?: Promise<Streamed<BudgetScheduleRow[]>>;
		/** the org's alert threshold as a fraction (0–1) */
		budgetThreshold?: number;
	} = $props();

	// The secondary panels stream in after first paint.
	const movers = latest(() => analysis.movers);
	const donuts = latest(() => analysis.donuts);
	const efficiency = latest(() => analysis.efficiency);
	const meters = latest(() => analysis.meters);
	const budgets = latest(() => budgetRows);

	const TAB_LABELS: Record<UsageTab, string> = {
		breakdown: 'Breakdown',
		movers: 'What changed',
		composition: 'Composition',
		efficiency: 'Efficiency',
		budgets: 'Budgets'
	};

	// The tab set is fixed for a page. Hiding a tab whose panel would be empty made
	// the bar reshuffle as the streams landed, so an empty panel says so inside itself.
	const tabs = $derived(USAGE_TABS.filter((t) => t !== 'budgets' || budgetRows !== undefined));

	// The URL can name a tab this page does not offer (a shared link from a page
	// with budgets); fall back to the breakdown rather than an empty panel.
	const active = $derived(tabs.includes(view.tab) ? view.tab : 'breakdown');
</script>

{#snippet emptyPanel(title: string, message: string)}
	<Card.Root>
		<Card.Header>
			<Card.Title>{title}</Card.Title>
		</Card.Header>
		<Card.Content>
			<p class="py-6 text-center text-sm text-muted-foreground">{message}</p>
		</Card.Content>
	</Card.Root>
{/snippet}

<Tabs.Root value={active} onValueChange={(v) => view.setTab(v as UsageTab)} class="min-w-0 gap-4">
	<Tabs.List class="max-w-full overflow-x-auto">
		{#each tabs as t (t)}
			<Tabs.Trigger value={t} class="whitespace-nowrap">{TAB_LABELS[t]}</Tabs.Trigger>
		{/each}
	</Tabs.List>

	<Tabs.Content value="breakdown">
		<section class="space-y-3">
			<div class="space-y-1 px-1">
				<h3 class="font-semibold">Detail by {dimensionLabel(analysis.groupBy).toLowerCase()}</h3>
				<p class="text-sm text-muted-foreground">
					{#if analysis.groupBy === 'line'}
						Every rate-card line in the window — model, the card it billed against, and the meter —
						ranked by spend. The unit price is derived from the line's own spend and volume, so it
						can be checked against the pricing page.
					{:else}
						Every series in the window, ranked by spend. Share is of total spend in scope.
					{/if}
				</p>
			</div>
			<UsageDetailTable
				rows={analysis.breakdown}
				dim={analysis.groupBy}
				total={analysis.totals.costUsd}
				{rowLabel}
				truncated={analysis.breakdownTruncated}
				limit={analysis.breakdownLimit}
			/>
		</section>
	</Tabs.Content>

	<Tabs.Content value="movers">
		<UsageStreamedPanel state={movers.current} title="What changed" rows={6}>
			{#snippet children(value)}
				<UsageMovers movers={value} dim={analysis.groupBy} {comparedWith} />
			{/snippet}
		</UsageStreamedPanel>
	</Tabs.Content>

	<Tabs.Content value="composition">
		<UsageStreamedPanel state={donuts.current} title="Composition">
			{#snippet skeleton()}
				<div class="grid gap-4 lg:grid-cols-3" aria-busy="true">
					{#each Array.from({ length: 3 }, (_, i) => i) as i (i)}
						<Card.Root>
							<Card.Header class="pb-2">
								<Skeleton class="h-4 w-28 rounded-md" />
							</Card.Header>
							<Card.Content class="flex justify-center">
								<Skeleton class="aspect-square w-40 rounded-full" />
							</Card.Content>
						</Card.Root>
					{/each}
				</div>
			{/snippet}
			{#snippet children(value)}
				{#if value.every((p) => p.rows.length === 0)}
					{@render emptyPanel('Composition', 'Nothing to break down in this window.')}
				{:else}
					<UsageDonutRow panels={value} scopeTotal={analysis.totals.costUsd} />
				{/if}
			{/snippet}
		</UsageStreamedPanel>
	</Tabs.Content>

	<!-- Cache behaviour and model efficiency answer the same question, so the
	     token meters sit above the per-model table in one tab. -->
	<Tabs.Content value="efficiency">
		<div class="space-y-4">
			<UsageStreamedPanel state={meters.current} title="Token meters" rows={6}>
				{#snippet children(value)}
					{#if value}
						<UsageTokenMeters breakdown={value} />
					{:else}
						{@render emptyPanel('Token meters', 'No token usage in this window.')}
					{/if}
				{/snippet}
			</UsageStreamedPanel>
			<UsageStreamedPanel state={efficiency.current} title="Model efficiency" rows={8}>
				{#snippet children(value)}
					{#if value.length === 0}
						{@render emptyPanel('Model efficiency', 'No model traffic in this window.')}
					{:else}
						<UsageModelEfficiency rows={value} />
					{/if}
				{/snippet}
			</UsageStreamedPanel>
		</div>
	</Tabs.Content>

	{#if budgetRows !== undefined}
		<Tabs.Content value="budgets">
			<UsageStreamedPanel state={budgets.current} title="Budgets" rows={4}>
				{#snippet children(value)}
					{#if value.length === 0}
						{@render emptyPanel(
							'Budgets',
							'No budget is set for this scope. Ceilings are set on projects, environments, teams and tokens.'
						)}
					{:else}
						<Card.Root>
							<Card.Header class="pb-2">
								<Card.Title>Budgets in scope</Card.Title>
								<Card.Description>
									Spend against each ceiling this period, most used first. Amber reaches the alert
									threshold, red the ceiling. Monthly windows forecast month-end spend from the
									month so far.
								</Card.Description>
							</Card.Header>
							<Card.Content>
								<BudgetSchedule rows={value} threshold={budgetThreshold} />
							</Card.Content>
						</Card.Root>
					{/if}
				{/snippet}
			</UsageStreamedPanel>
		</Tabs.Content>
	{/if}
</Tabs.Root>
