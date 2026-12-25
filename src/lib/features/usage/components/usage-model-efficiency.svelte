<script lang="ts">
	import { SPARE_COLUMN, type Column } from '#lib/components/data/data-table.ts';
	import DataTable from '#lib/components/data/data-table.svelte';
	import type { ModelEfficiency } from '#lib/features/usage/types.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { formatDuration, formatPct, formatUsdFixed } from '#lib/format.ts';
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
		{ key: 'model', label: m.usage_model(), cell: model, sortable: true },
		// The breakdown has it too.
		{
			...figure('perRequest', m.usage_cost_per_request(), (r) =>
				formatUsdFixed(r.costPerRequest, 4)
			),
			class: SPARE_COLUMN
		},
		figure('perTokens', m.usage_per_million_tokens(), (r) =>
			formatUsdFixed(r.costPer1kTokens * 1000)
		),
		figure('ratio', m.usage_output_per_input(), (r) => r.outputRatio?.toFixed(2) ?? '—'),
		figure('cache', m.usage_cache_share(), (r) => formatPct(r.cacheReadShare, 0)),
		figure('median', m.usage_median_time(), (r) => formatDuration(r.latencyP50)),
		figure('p95', m.usage_p95(), (r) => formatDuration(r.latencyP95))
	]);
</script>

{#snippet model(row: ModelEfficiency)}
	<!-- A cell grows with a long name instead of cutting it, so the name gets what the figures leave. -->
	<span
		class="flex max-w-[calc(100cqw-39.5rem)] min-w-0 flex-wrap items-baseline gap-x-2 @min-[58rem]/table:max-w-[calc(100cqw-48rem)] rows:max-w-none"
	>
		<span class="truncate font-medium" title={row.model}>{row.model}</span>
		{#if row.provider}<span class="text-xs text-muted-foreground">{row.provider}</span>{/if}
	</span>
{/snippet}

{#if rows.length}
	<DataTable
		caption={m.usage_model_efficiency()}
		{columns}
		rows={table.visible}
		rowKey={(r) => r.model}
		sort={{ key: table.sortKey, dir: table.sortDir }}
		onSort={table.toggleSort}
	/>
	<p class="mt-3 max-w-[72ch] text-muted-foreground">
		{m.usage_efficiency_note()}
	</p>
{:else}
	<p class="text-muted-foreground">{m.usage_no_request_reached_model()}</p>
{/if}
