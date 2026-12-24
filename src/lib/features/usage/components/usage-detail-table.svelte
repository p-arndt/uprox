<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Column } from '$lib/components/data/data-table';
	import DataTable from '$lib/components/data/data-table.svelte';
	import RowMenu from '$lib/components/data/row-menu.svelte';
	import { formatCost } from '$lib/features/requests/money';
	import { colorForSeries } from '$lib/features/usage/colors';
	import {
		dimensionLabel,
		isDerivedDimension,
		valueLabel,
		type UsageDimension
	} from '$lib/features/usage/group';
	import type { DimensionUsageRow } from '$lib/features/usage/types';
	import { formatCount, formatPct, formatTokens, formatUsdRate } from '$lib/format';
	import { createTableState } from '$lib/state/table.svelte';
	import UsageRowName from './usage-row-name.svelte';

	let {
		rows,
		dim,
		total,
		rowLabel,
		requestsHref,
		truncated = false,
		limit
	}: {
		rows: DimensionUsageRow[];
		dim: UsageDimension;
		/** spend of all traffic, so the shares are right past the last row */
		total: number;
		/** replaces the name and its link */
		rowLabel?: Snippet<[DimensionUsageRow, UsageDimension]>;
		/** the requests behind a row; null where the log has no matching filter */
		requestsHref?: (row: DimensionUsageRow) => string | null;
		truncated?: boolean;
		limit?: number;
	} = $props();

	// The rank is taken before sorting: a row keeps the colour it has in the chart.
	type Ranked = DimensionUsageRow & { rank: number };
	const share = (r: DimensionUsageRow) => (total > 0 ? r.costUsd / total : 0);
	const perRequestCost = (r: DimensionUsageRow) => (r.requests > 0 ? r.costUsd / r.requests : 0);
	const by = (of: (r: Ranked) => number) => (a: Ranked, b: Ranked) => of(a) - of(b);

	const table = createTableState<Ranked>({
		rows: () => rows.map((r, rank) => ({ ...r, rank })),
		sorters: {
			name: (a, b) =>
				valueLabel(dim, a.key, a.label).localeCompare(valueLabel(dim, b.key, b.label)),
			spend: by((r) => r.costUsd),
			share: by(share),
			requests: by((r) => r.requests),
			input: by((r) => r.inputTokens),
			output: by((r) => r.outputTokens),
			perRequest: by(perRequestCost),
			rate: by((r) => r.ratePerMtok ?? 0)
		},
		initialSort: 'spend',
		initialDir: 'desc',
		dirFor: (key) => (key === 'name' ? 'asc' : 'desc')
	});

	const figure = (key: string, label: string, text: (r: Ranked) => string): Column<Ranked> => ({
		key,
		label,
		text,
		numeric: true,
		sortable: true
	});

	// One request has several token types, so nothing can be said per request for these.
	const splitsRequests = $derived(isDerivedDimension(dim));
	const hasRate = $derived(rows.some((r) => r.ratePerMtok != null));
	const columns = $derived<Column<Ranked>[]>([
		{ key: 'name', label: dimensionLabel(dim), cell: name, sortable: true },
		figure('spend', 'Spend', (r) => formatCost(r.costUsd)),
		{ key: 'share', label: 'Share', cell: shareCell, numeric: true, sortable: true },
		...(splitsRequests ? [] : [figure('requests', 'Requests', (r) => formatCount(r.requests))]),
		figure('input', 'Input', (r) => formatTokens(r.inputTokens)),
		figure('output', 'Output', (r) => formatTokens(r.outputTokens)),
		...(splitsRequests
			? []
			: [figure('perRequest', 'Cost per request', (r) => formatCost(perRequestCost(r)))]),
		...(hasRate ? [figure('rate', 'Per 1M tokens', (r) => formatUsdRate(r.ratePerMtok))] : [])
	]);
	const linked = $derived(rows.some((r) => requestsHref?.(r)));
</script>

{#snippet name(row: Ranked)}
	<span class="flex min-w-0 items-center gap-2.5">
		<span
			class="size-2.5 shrink-0 rounded-[3px]"
			style:background-color={colorForSeries(dim, row.key, row.rank)}
			aria-hidden="true"
		></span>
		<span class="flex min-w-0 flex-wrap items-baseline gap-x-2">
			{#if rowLabel}
				{@render rowLabel(row, dim)}
			{:else}
				<UsageRowName {dim} value={row.key} label={row.label} />
			{/if}
			{#if row.hint}
				<span class="truncate text-xs text-muted-foreground">{row.hint}</span>
			{/if}
		</span>
	</span>
{/snippet}
{#snippet shareCell(row: Ranked)}
	<span class="inline-flex items-center justify-end gap-2.5">
		<span class="h-1.5 w-16 overflow-hidden rounded-full bg-border rows:hidden" aria-hidden="true">
			<span class="block h-full rounded-full bg-primary" style:width="{share(row) * 100}%"></span>
		</span>
		<span class="w-12 rows:w-auto">{formatPct(share(row))}</span>
	</span>
{/snippet}
{#snippet menu(row: Ranked)}
	{@const href = requestsHref?.(row)}
	{#if href}
		<RowMenu
			name={valueLabel(dim, row.key, row.label)}
			actions={[{ label: 'Show requests', href }]}
		/>
	{/if}
{/snippet}

<DataTable
	caption="Usage by {dimensionLabel(dim).toLowerCase()}"
	{columns}
	rows={table.visible}
	rowKey={(r) => r.key}
	sort={{ key: table.sortKey, dir: table.sortDir }}
	onSort={table.toggleSort}
	actions={linked ? menu : undefined}
/>
{#if truncated && limit}
	<p class="mt-3 text-muted-foreground">
		The {limit} largest by spend. Add a filter or choose a shorter range to see others.
	</p>
{/if}
