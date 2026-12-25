<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { navigating, page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import { m } from '#lib/paraglide/messages.js';
	import type { BudgetStatus } from '#lib/features/budget/budget.ts';
	import BudgetGauge from '#lib/features/budget/components/budget-gauge.svelte';
	import { formatWindow } from '#lib/features/usage/date-range.ts';
	import type { UsageDimension } from '#lib/features/usage/group.ts';
	import { requestsQuery } from '#lib/features/usage/requests-link.ts';
	import type { DimensionUsageRow, Streamed, UsageAnalysis } from '#lib/features/usage/types.ts';
	import { latest, type UsageView } from '#lib/features/usage/view.svelte.ts';
	import { can, type Binding } from '#lib/permissions.ts';
	import type { RequestFilter } from '#lib/request-view.ts';
	import UsageChartSection from './usage-chart-section.svelte';
	import UsageEmpty from './usage-empty.svelte';
	import UsagePanels from './usage-panels.svelte';
	import UsageStreamedPanel from './usage-streamed-panel.svelte';
	import UsageToolbar from './usage-toolbar.svelte';

	// Shared by the usage page and the pages of teams, projects and tokens. They differ in the
	// dimensions they allow, not in what can be asked.
	let {
		analysis,
		view,
		exportPath,
		rowLabel,
		requestScope,
		budgets,
		budgetThreshold
	}: {
		analysis: UsageAnalysis;
		/** the page's URL state (range, grouping, filters, refresh) */
		view: UsageView;
		/** the CSV endpoint; puts "Export CSV" into the toolbar */
		exportPath?: ResolvedPathname;
		/** replaces the name of a row, which otherwise links to its detail page */
		rowLabel?: Snippet<[DimensionUsageRow, UsageDimension]>;
		/**
		 * What the page is limited to, e.g. `{ tokenId }`, or `{}`. With it, rows offer
		 * "Show requests"; without it they could lead to requests of others, so they do not.
		 */
		requestScope?: RequestFilter;
		/** organization first; streamed after the page */
		budgets?: Promise<Streamed<BudgetStatus[]>>;
		budgetThreshold?: number;
	} = $props();

	const prevTotals = latest(() => analysis.prevTotals);
	const trend = latest(() => analysis.trend);
	const budgetStatuses = latest(() => budgets);
	const comparison = $derived(
		prevTotals.current === undefined ? 'pending' : prevTotals.current.failed ? 'failed' : 'ready'
	);
	const comparedWith = $derived(formatWindow(analysis.prevWindow.start, analysis.prevWindow.end));
	const dates = $derived(
		['today', 'yesterday', 'last-24h', 'custom'].includes(analysis.range)
			? null
			: formatWindow(analysis.window.start, analysis.window.end)
	);
	const hasTraffic = $derived(analysis.totals.requests > 0 || analysis.breakdown.length > 0);
	const showBudgets = $derived(
		!!budgetStatuses.current &&
			(budgetStatuses.current.failed || budgetStatuses.current.value.length > 0)
	);

	const mayReadRequests = $derived(
		((page.data.bindings ?? []) as Binding[]).some((b) => can([b], 'requests.read', b.scope))
	);
	function requestsHref(row: DimensionUsageRow): string | null {
		if (!requestScope) return null;
		const query = requestsQuery(
			{ dim: analysis.groupBy, value: row.key },
			{ range: analysis.range, filters: analysis.filters, scope: requestScope }
		);
		return query === null ? null : `${resolve('/app/requests')}?${query}`;
	}

	const busy = $derived(
		view.refreshing || (!!navigating.to && navigating.to.url.pathname === page.url.pathname)
	);
	let toolbarHeight = $state(0);
</script>

<!-- Table headers stick below the toolbar, so the offset they read is moved down by it. -->
<div class="min-w-0 [--usage-top:var(--shell-top)]">
	<div class="sticky top-(--usage-top) z-30" bind:clientHeight={toolbarHeight}>
		<UsageToolbar {analysis} {view} {exportPath} />
	</div>
	<div
		class="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-10 pt-8 transition-opacity {busy
			? 'opacity-60'
			: ''}"
		aria-busy={busy}
		style:--shell-top="calc(var(--usage-top) + {toolbarHeight}px)"
	>
		{#if hasTraffic}
			<UsageChartSection
				totals={analysis.totals}
				prevTotals={prevTotals.current?.value ?? null}
				{comparison}
				range={analysis.range}
				{comparedWith}
				period={view.rangeLabel}
				{dates}
				trend={trend.current?.value ?? []}
				grouped={analysis.grouped}
				groupBy={analysis.groupBy}
				bucket={analysis.bucket}
				onBucket={view.setBucket}
				metric={view.metric}
				onMetric={view.setMetric}
				chart={view.chart}
				onChart={view.setChart}
			/>
		{:else}
			<UsageEmpty {analysis} {view} />
		{/if}

		<!-- A budget belongs to its own period, so it shows without any request in the range. -->
		{#if showBudgets}
			<UsageStreamedPanel state={budgetStatuses.current} failure={m.usage_panel_failed_budgets()}>
				{#snippet children(value)}
					<BudgetGauge statuses={value} threshold={budgetThreshold} />
				{/snippet}
			</UsageStreamedPanel>
		{/if}

		{#if hasTraffic}
			<UsagePanels
				{analysis}
				{view}
				{comparedWith}
				{rowLabel}
				requestsHref={mayReadRequests ? requestsHref : undefined}
			/>
		{/if}
	</div>
</div>
