<script lang="ts">
	import type { Snippet } from 'svelte';
	import { projectColours } from '#lib/components/brand/project-colours.ts';
	import { SPARE_COLUMN, type Column } from '#lib/components/data/data-table.ts';
	import DataTable from '#lib/components/data/data-table.svelte';
	import RowMenu from '#lib/components/data/row-menu.svelte';
	import { OTHERS_COLOR } from '#lib/features/usage/colors.ts';
	import {
		dimensionLabel,
		dimensionNoun,
		isDerivedDimension,
		valueHint,
		valueLabel,
		type UsageDimension
	} from '#lib/features/usage/group.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { DimensionUsageRow } from '#lib/features/usage/types.ts';
	import {
		formatCount,
		formatPct,
		formatTokens,
		formatUsd,
		formatUsdFixed,
		formatUsdRate
	} from '#lib/format.ts';
	import { createTableState } from '#lib/state/table.svelte.ts';
	import UsageRowMark from './usage-row-mark.svelte';
	import UsageRowName from './usage-row-name.svelte';

	let {
		rows,
		dim,
		colours,
		total,
		rowLabel,
		requestsHref,
		truncated = false,
		limit
	}: {
		rows: DimensionUsageRow[];
		dim: UsageDimension;
		/** the chart's colours by key, so a row is the colour it has in the chart */
		colours: Map<string, string>;
		/** spend of all traffic, so the shares are right past the last row */
		total: number;
		/** replaces the name and its link */
		rowLabel?: Snippet<[DimensionUsageRow, UsageDimension]>;
		/** the requests behind a row; null where the log has no matching filter */
		requestsHref?: (row: DimensionUsageRow) => string | null;
		truncated?: boolean;
		limit?: number;
	} = $props();

	const share = (r: DimensionUsageRow) => (total > 0 ? r.costUsd / total : 0);
	const shareText = (r: DimensionUsageRow) =>
		share(r) > 0 && share(r) < 0.0005 ? '<0.1%' : formatPct(share(r));
	const perRequestCost = (r: DimensionUsageRow) => (r.requests > 0 ? r.costUsd / r.requests : 0);
	const by =
		(of: (r: DimensionUsageRow) => number) => (a: DimensionUsageRow, b: DimensionUsageRow) =>
			of(a) - of(b);

	const table = createTableState<DimensionUsageRow>({
		rows: () => rows,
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

	const figure = (
		key: string,
		label: string,
		text: (r: DimensionUsageRow) => string
	): Column<DimensionUsageRow> => ({
		key,
		label,
		text,
		numeric: true,
		sortable: true
	});

	// One request has several token types, so nothing can be said per request for these.
	const splitsRequests = $derived(isDerivedDimension(dim));
	const hasRate = $derived(rows.some((r) => r.ratePerMtok != null));
	const columns = $derived<Column<DimensionUsageRow>[]>([
		{ key: 'name', label: dimensionLabel(dim), cell: name, sortable: true },
		{ key: 'spend', label: m.usage_spend(), cell: spendCell, numeric: true, sortable: true },
		// The legend of the chart has the shares too.
		{
			key: 'share',
			label: m.usage_share(),
			cell: shareCell,
			numeric: true,
			sortable: true,
			// takes the room the names leave, so the bars can be compared
			class: `w-[30%] ${SPARE_COLUMN}`
		},
		...(splitsRequests
			? []
			: [figure('requests', m.usage_requests(), (r) => formatCount(r.requests))]),
		figure('input', m.usage_input(), (r) => formatTokens(r.inputTokens)),
		figure('output', m.usage_output(), (r) => formatTokens(r.outputTokens)),
		...(splitsRequests
			? []
			: [
					figure('perRequest', m.usage_cost_per_request(), (r) =>
						formatUsdFixed(perRequestCost(r), 4)
					)
				]),
		...(hasRate
			? [figure('rate', m.usage_per_million_tokens(), (r) => formatUsdRate(r.ratePerMtok))]
			: [])
	]);
	const linked = $derived(rows.some((r) => requestsHref?.(r)));
	const marks = $derived(projectColours(rows.map((r) => r.label)));
</script>

{#snippet name(row: DimensionUsageRow)}
	<!-- A cell grows with a long name instead of cutting it, so the name gets what the figures leave. -->
	<span
		class="flex max-w-[calc(100cqw-33.5rem)] min-w-0 items-center gap-3 @min-[58rem]/table:max-w-[calc(100cqw-43.5rem)] rows:max-w-none"
	>
		<UsageRowMark {dim} value={row.key} label={row.label} colour={marks.get(row.label)} large />
		<span class="flex min-w-0 flex-col">
			{#if rowLabel}
				{@render rowLabel(row, dim)}
			{:else}
				<UsageRowName {dim} value={row.key} label={row.label} />
			{/if}
			{#if valueHint(dim, row.key, row.hint)}
				<span class="truncate text-xs text-muted-foreground">
					{valueHint(dim, row.key, row.hint)}
				</span>
			{/if}
		</span>
	</span>
{/snippet}
{#snippet spendCell(row: DimensionUsageRow)}
	<span class="font-medium" title={formatUsd(row.costUsd)}>
		{formatUsdFixed(row.costUsd)}
	</span>
{/snippet}
<!-- The bar has the colour of the row in the chart, so the table explains it too. Its full
     length is all spend, as the percentage beside it says. -->
{#snippet shareCell(row: DimensionUsageRow)}
	<span class="flex items-center justify-end gap-2.5 rows:justify-start">
		<span
			class="h-1 min-w-20 flex-1 overflow-hidden rounded-full bg-border rows:max-w-20 rows:min-w-12"
			aria-hidden="true"
		>
			<span
				class="block h-full rounded-full"
				style:width="{share(row) * 100}%"
				style:min-width={share(row) > 0 ? '3px' : undefined}
				style:background-color={colours.get(row.key) ?? OTHERS_COLOR}
			></span>
		</span>
		<span class="w-12 rows:w-auto">{shareText(row)}</span>
	</span>
{/snippet}
{#snippet menu(row: DimensionUsageRow)}
	{const href = $derived(requestsHref?.(row))}
	{#if href}
		<RowMenu
			name={valueLabel(dim, row.key, row.label)}
			actions={[{ label: m.usage_show_requests(), href }]}
		/>
	{/if}
{/snippet}

<DataTable
	caption={m.usage_table_caption({ dimension: dimensionNoun(dim) })}
	{columns}
	rows={table.visible}
	rowKey={(r) => r.key}
	tall
	sort={{ key: table.sortKey, dir: table.sortDir }}
	onSort={table.toggleSort}
	actions={linked ? menu : undefined}
/>
{#if truncated && limit}
	<p class="mt-3 text-muted-foreground">
		{m.usage_truncated({ limit })}
	</p>
{/if}
