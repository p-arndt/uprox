<script lang="ts" generics="T">
	import { m } from '#lib/paraglide/messages.js';
	import type { Snippet } from 'svelte';
	import SelectField from '#lib/components/form/select-field.svelte';
	import SortableHeader from '#lib/components/form/sortable-header.svelte';
	import { inSentence } from '#lib/i18n.ts';
	import { Button } from '#lib/components/ui/button/index.js';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import type { Column, Sort } from './data-table';

	let {
		caption,
		columns,
		rows,
		rowKey,
		rowHref,
		sort,
		onSort,
		actions,
		empty,
		loading = false,
		skeletonRows = 5,
		tall = false,
		collapse = 'md'
	}: {
		/** names the table for screen readers */
		caption: string;
		/** the first column identifies the row and becomes its heading when stacked */
		columns: Column<T>[];
		rows: T[];
		rowKey: (row: T) => string;
		/** makes the whole row open this page */
		rowHref?: (row: T) => string;
		sort?: Sort;
		/** called with the column key; flip the direction when it is already active */
		onSort?: (key: string) => void;
		/** usually a RowMenu */
		actions?: Snippet<[T]>;
		/** shown instead of the table when there are no rows */
		empty?: Snippet;
		/** placeholders without rows; with rows they stay and dim */
		loading?: boolean;
		skeletonRows?: number;
		/** rows hold two lines of text; placeholders then have the same height */
		tall?: boolean;
		/** width of the table below which rows stack: sm 34rem, md 46rem, lg 60rem */
		collapse?: 'sm' | 'md' | 'lg';
	} = $props();

	const sortable = $derived(onSort ? columns.filter((c) => c.sortable) : []);
	const ARIA_SORT = { asc: 'ascending', desc: 'descending' } as const;

	const CELL =
		'px-3 py-2 align-middle first:pl-0 last:pr-0 rows:block rows:h-auto rows:min-w-0 rows:p-0 rows:text-left';
	// Drawn by the first cell but sized by the row: a pseudo element on the row itself would
	// become a cell of its own. It reaches past the text so the text keeps its left edge.
	const HOVER =
		'before:absolute before:-inset-x-3 before:inset-y-0 before:-z-10 before:rounded-lg group-hover/row:before:bg-muted group-has-[[aria-expanded=true]]/row:before:bg-muted';
	// Stacked cells lose their column header, so each one carries its own label.
	const LABELLED =
		'rows:before:block rows:before:text-xs rows:before:text-muted-foreground rows:before:content-[attr(data-label)]';
</script>

{#snippet content(column: Column<T>, row: T)}
	{#if column.cell}
		{@render column.cell(row)}
	{:else}
		{column.text?.(row) ?? '—'}
	{/if}
{/snippet}

{#if !loading && rows.length === 0 && empty}
	{@render empty()}
{:else}
	<div class="@container/table" data-collapse={collapse}>
		{#if sortable.length && sort}
			<div class="hidden items-end gap-2 border-b pb-3 rows:flex">
				<SelectField
					aria-label={m.data_table_sort_by()}
					value={sort.key}
					options={sortable.map((c) => ({
						value: c.key,
						label: m.data_table_sort_by_column({ column: inSentence(c.label) })
					}))}
					onValueChange={(key) => onSort?.(key)}
					class="w-full"
				/>
				<Button
					variant="outline"
					size="icon"
					class="border-edge"
					aria-label={sort.dir === 'asc'
						? m.data_table_sort_descending()
						: m.data_table_sort_ascending()}
					onclick={() => onSort?.(sort.key)}
				>
					{#if sort.dir === 'asc'}<ArrowUp />{:else}<ArrowDown />{/if}
				</Button>
			</div>
		{/if}
		<!-- display: block and grid remove the implied roles, so they are spelled out. -->
		<!-- svelte-ignore a11y_no_redundant_roles -->
		<table role="table" class="w-full rows:block" aria-busy={loading}>
			<caption class="sr-only">{caption}</caption>
			<thead role="rowgroup" class="rows:sr-only">
				<tr role="row">
					{#each columns as column (column.key)}
						<th
							role="columnheader"
							scope="col"
							aria-sort={sort?.key === column.key ? ARIA_SORT[sort.dir] : undefined}
							class="sticky top-(--shell-top) z-20 h-9 bg-background px-3 font-normal whitespace-nowrap text-muted-foreground shadow-[inset_0_-1px_var(--rule)] first:pl-0 last:pr-0 {column.numeric
								? 'text-right'
								: 'text-left'} {column.class ?? ''}"
						>
							{#if column.sortable && onSort}
								<SortableHeader
									label={column.label}
									active={sort?.key === column.key}
									dir={sort?.dir ?? 'asc'}
									numeric={column.numeric}
									onclick={() => onSort(column.key)}
								/>
							{:else}
								{column.label}
							{/if}
						</th>
					{/each}
					{#if actions}
						<th
							role="columnheader"
							scope="col"
							class="sticky top-(--shell-top) z-20 w-10 bg-background shadow-[inset_0_-1px_var(--rule)]"
						>
							<span class="sr-only">{m.data_table_actions()}</span>
						</th>
					{/if}
				</tr>
			</thead>
			<tbody role="rowgroup" class="rows:block {loading && rows.length ? 'opacity-60' : ''}">
				{#if loading && rows.length === 0}
					{#each { length: skeletonRows }, i (i)}
						<tr role="row" class="border-b rows:grid rows:grid-cols-2 rows:gap-3 rows:py-3">
							{#each columns as column (column.key)}
								<td
									role="cell"
									class="{CELL} {tall ? 'h-13' : 'h-11'} rows:first:col-span-2 {column.class ?? ''}"
								>
									<div
										class="h-2.5 animate-pulse rounded-sm bg-border {column.numeric
											? 'ml-auto w-14 rows:ml-0'
											: 'w-3/5'}"
									></div>
								</td>
							{/each}
							{#if actions}<td role="cell" class="rows:hidden"></td>{/if}
						</tr>
					{/each}
				{:else}
					{#each rows as row (rowKey(row))}
						<tr
							role="row"
							class="group/row relative z-0 border-b rows:grid rows:grid-cols-2 rows:gap-x-4 rows:gap-y-2 rows:py-3"
						>
							{#each columns as column, i (column.key)}
								<td
									role="cell"
									data-label={column.label}
									class="{CELL} {tall ? 'h-13' : 'h-11'} {column.numeric
										? 'text-right tabular-nums'
										: ''} {i === 0 ? `rows:col-span-2 ${HOVER}` : LABELLED} {i === 0 && actions
										? 'rows:pr-10'
										: ''} {column.class ?? ''}"
								>
									{#if i === 0 && rowHref}
										<!-- eslint-disable svelte/no-navigation-without-resolve -- callers pass resolved paths -->
										<a href={rowHref(row)} class="after:absolute after:inset-0">
											{@render content(column, row)}
										</a>
										<!-- eslint-enable svelte/no-navigation-without-resolve -->
									{:else}
										{@render content(column, row)}
									{/if}
								</td>
							{/each}
							{#if actions}
								<td
									role="cell"
									class="relative z-10 w-10 text-right rows:absolute rows:top-1.5 rows:right-0"
								>
									{@render actions(row)}
								</td>
							{/if}
						</tr>
					{/each}
				{/if}
			</tbody>
		</table>
		{#if loading}<p class="sr-only" role="status">{m.components_loading()}</p>{/if}
	</div>
{/if}
