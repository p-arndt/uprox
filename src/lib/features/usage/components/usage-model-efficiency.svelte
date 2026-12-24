<script lang="ts">
	import { SPARE_COLUMN, type Column } from '#lib/components/data/data-table.ts';
	import DataTable from '#lib/components/data/data-table.svelte';
	import { formatCost } from '#lib/features/requests/money.ts';
	import type { ModelEfficiency } from '#lib/features/usage/types.ts';
	import { formatDuration, formatPct } from '#lib/format.ts';
	import { createTableState } from '#lib/state/table.svelte.ts';

	let { rows }: { rows: ModelEfficiency[] } = $props();

	const by =
		(of: (r: ModelEfficiency) => number | null) => (a: ModelEfficiency, b: ModelEfficiency) =>
			(of(a) ?? -1) - (of(b) ?? -1);

	const table = createTableState<ModelEfficiency>({
		rows: () => rows,
		sorters: {
			model: (a, b) => a.model.localeCompare(b.model),
			perRequest: by((r) => r.costPerRequest),
			perTokens: by((r) => r.costPer1kTokens),
			ratio: by((r) => r.outputRatio),
			cache: by((r) => r.cacheReadShare),
			median: by((r) => r.latencyP50),
			p95: by((r) => r.latencyP95)
		},
		initialSort: 'perTokens',
		initialDir: 'desc',
		dirFor: (key) => (key === 'model' ? 'asc' : 'desc')
	});

	const figure = (
		key: string,
		label: string,
		text: (r: ModelEfficiency) => string
	): Column<ModelEfficiency> => ({ key, label, text, numeric: true, sortable: true });
	const columns = $derived<Column<ModelEfficiency>[]>([
		{ key: 'model', label: 'Model', cell: model, sortable: true },
		// The breakdown has it too.
		{
			...figure('perRequest', 'Cost per request', (r) => formatCost(r.costPerRequest)),
			class: SPARE_COLUMN
		},
		figure('perTokens', 'Per 1K tokens', (r) => formatCost(r.costPer1kTokens)),
		figure('ratio', 'Output per input', (r) => r.outputRatio?.toFixed(2) ?? '—'),
		figure('cache', 'Cache share', (r) => formatPct(r.cacheReadShare, 0)),
		figure('median', 'Median time', (r) => formatDuration(r.latencyP50)),
		figure('p95', '95th percentile', (r) => formatDuration(r.latencyP95))
	]);
</script>

{#snippet model(row: ModelEfficiency)}
	<!-- A cell grows with a long name instead of cutting it, so the name gets what the figures leave. -->
	<span
		class="flex max-w-[calc(100cqw-39.5rem)] min-w-0 flex-wrap items-baseline gap-x-2 @min-[58rem]/table:max-w-[calc(100cqw-48rem)] rows:max-w-none"
	>
		<span class="truncate font-mono font-medium" title={row.model}>{row.model}</span>
		{#if row.provider}<span class="text-xs text-muted-foreground">{row.provider}</span>{/if}
	</span>
{/snippet}

{#if rows.length}
	<DataTable
		caption="Model efficiency"
		{columns}
		rows={table.visible}
		rowKey={(r) => r.model}
		sort={{ key: table.sortKey, dir: table.sortDir }}
		onSort={table.toggleSort}
	/>
	<p class="mt-3 max-w-[72ch] text-muted-foreground">
		A model with a low price per token still costs more per answer when it writes longer ones.
		Compare the price with output per input.
	</p>
{:else}
	<p class="text-muted-foreground">No request reached a model in this range.</p>
{/if}
