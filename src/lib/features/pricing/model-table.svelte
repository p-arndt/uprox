<script lang="ts">
	import type { Snippet } from 'svelte';
	import ModelMark from '#lib/components/brand/model-mark.svelte';
	import CopyButton from '#lib/components/data/copy-button.svelte';
	import DataTable from '#lib/components/data/data-table.svelte';
	import type { Column } from '#lib/components/data/data-table.ts';
	import StatusMark from '#lib/components/data/status-mark.svelte';
	import type { ModelRow, ModelView } from './catalog';
	import { longThreshold, rateDecimals, ratesOf, type Rates } from './pricing';
	import RateValue from './rate-value.svelte';
	import { m } from '#lib/paraglide/messages.js';

	let {
		rows,
		view,
		known,
		hrefFor,
		onSort,
		empty
	}: {
		rows: ModelRow[];
		view: ModelView;
		/** false while the gateway does not say what connections serve */
		known: boolean;
		/** opens the side panel of a model */
		hrefFor: (model: string) => string;
		onSort: (key: string) => void;
		empty: Snippet;
	} = $props();

	const long = $derived(view.card === 'long');
	const rates = (row: ModelRow): Rates | null => row.price && ratesOf(row.price, view.card);

	const threshold = (row: ModelRow) =>
		row.price && longThreshold(row.price).toLocaleString('en-US');

	const decimals = $derived.by(() => {
		const most = { input: 2, output: 2, cacheRead: 2, cacheWrite: 2 };
		for (const row of rows) {
			const r = rates(row);
			if (!r) continue;
			most.input = Math.max(most.input, rateDecimals(r.input));
			most.output = Math.max(most.output, rateDecimals(r.output));
			most.cacheRead = Math.max(most.cacheRead, rateDecimals(r.cacheRead.value));
			most.cacheWrite = Math.max(most.cacheWrite, rateDecimals(r.cacheWrite.value));
		}
		return most;
	});

	const columns: Column<ModelRow>[] = $derived([
		{ key: 'model', label: m.models_col_model(), cell: model, sortable: true },
		{ key: 'served', label: m.models_col_served(), cell: served, class: 'rows:col-span-2' },
		{ key: 'input', label: m.models_input(), numeric: true, sortable: true, cell: input },
		{ key: 'output', label: m.models_output(), numeric: true, sortable: true, cell: output },
		{ key: 'read', label: m.models_cache_read(), numeric: true, cell: read, class: 'rows:hidden' },
		{
			key: 'write',
			label: m.models_cache_write(),
			numeric: true,
			cell: write,
			class: 'rows:hidden'
		},
		...(long
			? [{ key: 'from', label: m.models_col_from(), numeric: true, text: threshold }]
			: [{ key: 'price', label: m.models_price(), cell: price, class: 'rows:col-span-2' }])
	]);
</script>

{#snippet model(row: ModelRow)}
	<span class="flex min-w-0 items-center gap-2.5">
		<ModelMark model={row.model} class="size-5 rounded-md" />
		<span class="flex min-w-0 items-center gap-1">
			<!-- eslint-disable svelte/no-navigation-without-resolve -- the page passes a resolved path -->
			<a
				href={hrefFor(row.model)}
				data-model={row.model}
				class="font-medium break-all after:absolute after:inset-0"
			>
				{row.model}
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
			<CopyButton
				text={row.model}
				label={m.models_copy({ name: row.model })}
				class="relative z-10 text-muted-foreground pointer-fine:opacity-0 pointer-fine:group-hover/row:opacity-100 pointer-fine:focus-visible:opacity-100"
			/>
		</span>
	</span>
{/snippet}
{#snippet served(row: ModelRow)}
	{#if row.servedBy.length}
		{row.servedBy.map((c) => c.label).join(', ')}
	{:else}
		<span class="text-muted-foreground">
			{known ? m.models_no_connection() : m.models_unknown()}
		</span>
	{/if}
{/snippet}
{#snippet input(row: ModelRow)}
	<RateValue rate={rates(row)?.input ?? null} decimals={decimals.input} />
{/snippet}
{#snippet output(row: ModelRow)}
	<RateValue rate={rates(row)?.output ?? null} decimals={decimals.output} />
{/snippet}
{#snippet read(row: ModelRow)}
	<RateValue rate={rates(row)?.cacheRead ?? null} decimals={decimals.cacheRead} />
{/snippet}
{#snippet write(row: ModelRow)}
	<RateValue rate={rates(row)?.cacheWrite ?? null} decimals={decimals.cacheWrite} />
{/snippet}
{#snippet price(row: ModelRow)}
	{#if !row.price}
		<StatusMark status="attention" label={m.models_no_price()} />
	{:else if row.price.source === 'custom'}
		{m.models_custom()}
	{:else}
		<span class="text-muted-foreground">{m.models_default()}</span>
	{/if}
{/snippet}

<!-- Opening the panel must not move the list behind it. -->
<div data-sveltekit-reset={false}>
	<DataTable
		caption={m.models_table_caption()}
		{columns}
		{rows}
		rowKey={(row) => row.model}
		sort={{ key: view.sort, dir: view.dir }}
		{onSort}
		{empty}
	/>
</div>
