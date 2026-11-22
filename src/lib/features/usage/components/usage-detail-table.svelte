<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { DimensionUsageRow } from '#lib/features/usage/types.ts';
	import { colorForSeries } from '#lib/features/usage/colors.ts';
	import { isDerivedDimension, type UsageDimension } from '#lib/features/usage/group.ts';
	import { formatUsd, formatTokens, formatCount, formatUsdRate } from '#lib/format.ts';
	import { createTableState } from '#lib/state/table.svelte.ts';
	import * as Table from '#lib/components/ui/table/index.js';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';

	// The numeric view of the grouping — and the table view the accessibility
	// pass requires, so every figure the chart encodes in colour is also readable
	// as text. Sorting is client-side: the server already returned the full
	// (top-N) row set, so re-sorting shouldn't cost a round trip.

	let {
		rows,
		dim,
		total,
		rowLabel,
		truncated = false,
		limit
	}: {
		rows: DimensionUsageRow[];
		dim: UsageDimension;
		/** window spend across ALL traffic, so the share column is honest past top-N */
		total: number;
		/** renders a row's name cell, so each page owns its own drill-down links */
		rowLabel?: Snippet<[DimensionUsageRow, UsageDimension]>;
		truncated?: boolean;
		limit?: number;
	} = $props();

	type SortKey = 'cost' | 'requests' | 'tokens' | 'rate' | 'denied' | 'label';

	// A meter or a billing line decomposes a request rather than describing one,
	// so one request feeds several rows at once and the per-request columns would
	// print a zero that can't be right at any value. They're dropped instead.
	const perRequest = $derived(!isDerivedDimension(dim));
	// The unit price is only offered where a row really is one rate — a billing
	// line. Elsewhere every row carries a null and the column stays away.
	const hasRate = $derived(rows.some((r) => r.ratePerMtok != null));

	const COLUMNS = $derived([
		{ key: 'label', label: 'Name', numeric: false },
		{ key: 'cost', label: 'Spend', numeric: true },
		...(perRequest ? [{ key: 'requests', label: 'Requests', numeric: true }] : []),
		{ key: 'tokens', label: 'Tokens', numeric: true },
		...(hasRate ? [{ key: 'rate', label: '$/Mtok', numeric: true }] : []),
		...(perRequest ? [{ key: 'denied', label: 'Denied', numeric: true }] : [])
	] as { key: SortKey; label: string; numeric: boolean }[]);

	const tokensOf = (r: DimensionUsageRow) => r.inputTokens + r.outputTokens;

	// A lone series is drawn in the chart accent, so its swatch matches the bar.
	const single = $derived(rows.length === 1);
	const swatchColor = (rank: number, key: string) =>
		single ? 'var(--chart-1)' : colorForSeries(dim, key, rank);

	type Ranked = { row: DimensionUsageRow; rank: number };
	const byNumber = (f: (r: DimensionUsageRow) => number) => (a: Ranked, b: Ranked) =>
		f(a.row) - f(b.row);

	// Rank is captured BEFORE sorting: the swatch has to keep matching the chart,
	// which always stacks in cost order. Sorting by requests re-orders the rows
	// but must not repaint them.
	const table = createTableState<Ranked>({
		rows: () => rows.map((r, i) => ({ row: r, rank: i })),
		sorters: {
			cost: byNumber((r) => r.costUsd),
			requests: byNumber((r) => r.requests),
			tokens: byNumber(tokensOf),
			rate: byNumber((r) => r.ratePerMtok ?? 0),
			denied: byNumber((r) => r.denied),
			label: (a, b) => a.row.label.toLowerCase().localeCompare(b.row.label.toLowerCase())
		},
		initialSort: 'cost',
		initialDir: 'desc',
		// numbers are most useful largest-first; names alphabetically
		dirFor: (key) => (key === 'label' ? 'asc' : 'desc')
	});
</script>

<!-- The data-table utility gives the tile surface and the 36px header / 44px row
     rhythm; numeric cells carry data-numeric and read as mono figures. -->
<div class="data-table">
	<Table.Root class="min-w-[42rem] text-sm">
		<Table.Header>
			<Table.Row class="hover:bg-transparent">
				{#each COLUMNS as c (c.key)}
					<Table.Head
						scope="col"
						data-numeric={c.numeric || undefined}
						aria-sort={table.sortKey === c.key
							? table.sortDir === 'desc'
								? 'descending'
								: 'ascending'
							: 'none'}
						class={c.numeric ? 'text-right' : ''}
					>
						<button
							type="button"
							onclick={() => table.toggleSort(c.key)}
							class="inline-flex items-center gap-1 transition-colors hover:text-foreground {table.sortKey ===
							c.key
								? 'text-foreground'
								: ''}"
						>
							{c.label}
							{#if table.sortKey === c.key}
								{#if table.sortDir === 'desc'}<ArrowDown class="size-3" />{:else}<ArrowUp
										class="size-3"
									/>{/if}
							{/if}
						</button>
					</Table.Head>
				{/each}
				<Table.Head scope="col" data-numeric class="w-28 text-right">Share</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each table.visible as { row, rank } (row.key)}
				{@const share = total > 0 ? row.costUsd / total : 0}
				<Table.Row class="hover:bg-muted/40">
					<Table.Cell>
						<span class="flex min-w-0 items-center gap-2">
							<span
								class="size-2.5 shrink-0 rounded-[3px]"
								style="background-color: {swatchColor(rank, row.key)}"
								aria-hidden="true"
							></span>
							{#if rowLabel}
								{@render rowLabel(row, dim)}
							{:else}
								<span class="truncate font-medium" title={row.label}>{row.label}</span>
							{/if}
							{#if row.hint}
								<span class="shrink-0 text-xs text-muted-foreground">{row.hint}</span>
							{/if}
						</span>
					</Table.Cell>
					<Table.Cell data-numeric class="font-semibold">{formatUsd(row.costUsd)}</Table.Cell>
					{#if perRequest}
						<Table.Cell data-numeric>{formatCount(row.requests)}</Table.Cell>
					{/if}
					<Table.Cell data-numeric>{formatTokens(tokensOf(row))}</Table.Cell>
					{#if hasRate}
						<Table.Cell data-numeric class="text-muted-foreground">
							{formatUsdRate(row.ratePerMtok)}
						</Table.Cell>
					{/if}
					{#if perRequest}
						<Table.Cell data-numeric class={row.denied > 0 ? 'text-destructive' : ''}>
							{formatCount(row.denied)}
						</Table.Cell>
					{/if}
					<Table.Cell data-numeric class="pl-3">
						<span class="flex items-center justify-end gap-2">
							<span class="h-1.5 w-14 overflow-hidden rounded-full bg-muted">
								<span
									class="block h-full rounded-full"
									style="width: {Math.min(100, share * 100)}%; background-color: {swatchColor(
										rank,
										row.key
									)}"
								></span>
							</span>
							<span class="w-12 text-right text-xs text-muted-foreground">
								{(share * 100).toFixed(1)}%
							</span>
						</span>
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>

{#if truncated && limit}
	<p class="pt-2 text-xs text-muted-foreground">
		Showing the top {limit} by spend. Narrow the window or add a filter to see the rest.
	</p>
{/if}
