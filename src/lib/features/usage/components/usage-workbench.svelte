<script lang="ts">
	import type { Snippet } from 'svelte';
	import * as Card from '#lib/components/ui/card/index.js';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import ChartColumn from '@lucide/svelte/icons/chart-column';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.js';
	import UsageHeadline from '#lib/features/usage/components/usage-headline.svelte';
	import UsageToolbarControls from '#lib/features/usage/components/usage-toolbar-controls.svelte';
	import UsageAnalysisCard from '#lib/features/usage/components/usage-analysis-card.svelte';
	import UsageDeepDive from '#lib/features/usage/components/usage-deep-dive.svelte';
	import UsageStreamedPanel from '#lib/features/usage/components/usage-streamed-panel.svelte';
	import BudgetSchedule from '#lib/features/budget/components/budget-schedule.svelte';
	import type { UsageDimension } from '#lib/features/usage/group.ts';
	import type { DimensionUsageRow, Streamed, UsageAnalysis } from '#lib/features/usage/types.ts';
	import type { BudgetScheduleRow } from '#lib/features/budget/schedule.ts';
	import { USAGE_RANGES, widerRanges } from '#lib/features/usage/range.ts';
	import { formatWindow } from '#lib/features/usage/date-range.ts';
	import { relativeTime } from '#lib/format.ts';
	import { latest, type UsageView } from '#lib/features/usage/view.svelte.ts';
	import type { ResolvedPathname } from '$app/types';

	// The whole cost-analysis surface, shared verbatim by the org usage page and
	// the project / token detail pages. Those pages differ only in which
	// dimensions they allow and what identity header sits above — not in the
	// depth of analysis they offer, which is why this is one component and not
	// three near-copies. Budgets are the one part only the org page has: the
	// detail pages don't pass `budgetRows`, so they get no Budgets tab.

	let {
		analysis,
		view,
		exportPath,
		rowLabel,
		budgetRows,
		budgetThreshold
	}: {
		analysis: UsageAnalysis;
		/** the page's URL-state controller (window, grouping, filters, refresh, tab) */
		view: UsageView;
		/** the page's resolved CSV export endpoint; omit to hide the export menu */
		exportPath?: ResolvedPathname;
		/** renders a row's name cell, so each page owns its own drill-down links */
		rowLabel?: Snippet<[DimensionUsageRow, UsageDimension]>;
		/** budgets in scope, one row per window, streamed after first paint; omit to hide them */
		budgetRows?: Promise<Streamed<BudgetScheduleRow[]>>;
		budgetThreshold?: number;
	} = $props();

	const hasTraffic = $derived(analysis.totals.requests > 0 || analysis.breakdown.length > 0);

	// streamed after first paint
	const prevTotals = latest(() => analysis.prevTotals);
	const tokenTypes = latest(() => analysis.tokenTypes);
	const budgets = latest(() => budgetRows);
	const comparison = $derived(
		prevTotals.current === undefined ? 'pending' : prevTotals.current.failed ? 'failed' : 'ready'
	);
	const comparedWith = $derived(formatWindow(analysis.prevWindow.start, analysis.prevWindow.end));

	const widen = $derived(
		widerRanges(analysis.range).map((key) => ({
			key,
			label: USAGE_RANGES.find((r) => r.key === key)?.label ?? key
		}))
	);
</script>

<UsageToolbarControls {analysis} {view} {exportPath} />

{#if !hasTraffic}
	<EmptyState
		icon={ChartColumn}
		title={view.filtered
			? `No gateway traffic for ${view.rangeLabel} matching these filters`
			: `No gateway traffic for ${view.rangeLabel}`}
		description={analysis.lastRequestAt
			? `Last request: ${relativeTime(analysis.lastRequestAt)}.`
			: 'Costs appear here once a client has sent its first request through the gateway.'}
	>
		{#if !analysis.lastRequestAt}
			<Button href={resolve('app/connect')} size="sm">Connect a client</Button>
		{/if}
		{#each widen as w (w.key)}
			<Button
				href={view.hrefWith({ range: w.key })}
				variant="outline"
				size="sm"
				data-sveltekit-reset={false}
			>
				Show {w.label.toLowerCase()}
			</Button>
		{/each}
		{#if view.filtered}
			<Button variant="ghost" size="sm" onclick={() => view.setFilters([])}>Clear filters</Button>
		{/if}
	</EmptyState>

	<!-- A ceiling belongs to the billing period, not to the window on screen, so
	     the budgets stay on a quiet day too. -->
	{#if budgetRows !== undefined}
		<UsageStreamedPanel state={budgets.current} title="Budgets" rows={3}>
			{#snippet children(value)}
				{#if value.length > 0}
					<Card.Root>
						<Card.Header class="pb-2">
							<Card.Title>Budgets in scope</Card.Title>
						</Card.Header>
						<Card.Content>
							<BudgetSchedule rows={value} threshold={budgetThreshold} />
						</Card.Content>
					</Card.Root>
				{/if}
			{/snippet}
		</UsageStreamedPanel>
	{/if}
{:else}
	<UsageHeadline
		totals={analysis.totals}
		prevTotals={prevTotals.current?.value ?? null}
		{comparison}
		{comparedWith}
		series={analysis.series}
	/>

	<UsageAnalysisCard
		grouped={analysis.grouped}
		tokenTypes={tokenTypes.current?.value}
		groupBy={analysis.groupBy}
		rangeLabel={view.rangeLabel}
		bucket={analysis.bucket}
		bucketHref={(b) => view.hrefWith({ bucket: b })}
		metric={view.metric}
		onMetric={view.setMetric}
	/>

	<UsageDeepDive {analysis} {view} {comparedWith} {rowLabel} {budgetRows} {budgetThreshold} />
{/if}
