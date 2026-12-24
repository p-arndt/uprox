<script lang="ts">
	import type { Column } from '#lib/components/data/data-table.ts';
	import DataTable from '#lib/components/data/data-table.svelte';
	import DefinitionList from '#lib/components/data/definition-list.svelte';
	import Definition from '#lib/components/data/definition.svelte';
	import { formatCost } from '#lib/features/requests/money.ts';
	import type { TokenMeterBreakdown } from '#lib/features/usage/meter-types.ts';
	import { cacheSavings, meterRows } from '#lib/features/usage/token-meters.ts';
	import { formatPct, formatTokens, formatUsd } from '#lib/format.ts';

	let { breakdown }: { breakdown: TokenMeterBreakdown } = $props();

	const rows = $derived(meterRows(breakdown.meters, breakdown.totalTokens));
	type Row = (typeof rows)[number];
	const saved = $derived(cacheSavings(breakdown));

	const columns = $derived<Column<Row>[]>([
		{ key: 'type', label: 'Type', cell: type },
		{ key: 'tokens', label: 'Tokens', text: (r) => formatTokens(r.tokens), numeric: true },
		{ key: 'share', label: 'Share', text: (r) => formatPct(r.share), numeric: true },
		{ key: 'cost', label: 'Cost', text: (r) => formatCost(r.costUsd), numeric: true }
	]);
</script>

{#snippet type(row: Row)}
	<span class="flex items-baseline gap-2.5">
		<span
			class="size-2.5 shrink-0 rounded-[3px]"
			style:background-color={row.color}
			aria-hidden="true"
		></span>
		<span>
			<span class="font-medium">{row.label}</span>
			<span class="block text-xs text-muted-foreground">{row.hint}</span>
		</span>
	</span>
{/snippet}

{#if breakdown.totalTokens === 0}
	<p class="text-muted-foreground">No tokens in this range.</p>
{:else}
	<div class="grid gap-x-12 gap-y-8 xl:grid-cols-[minmax(0,1fr)_24rem]">
		<div class="min-w-0">
			<div class="mb-3 flex h-3 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
				{#each rows as row (row.key)}
					<div style:width="{row.share * 100}%" style:background-color={row.color}></div>
				{/each}
			</div>
			<DataTable
				caption="Tokens by type"
				{columns}
				{rows}
				rowKey={(r) => r.key}
				collapse="sm"
				tall
			/>
		</div>
		<section aria-labelledby="cache-savings">
			<h3 id="cache-savings" class="mb-3 font-medium">Saved by caching</h3>
			<DefinitionList>
				<Definition term="Without caching">{formatUsd(saved.listCost)}</Definition>
				<Definition term="Provider cache" note="Estimated from the prices of cached input">
					{formatUsd(breakdown.providerCacheSavedUsd)}
				</Definition>
				<Definition term="uprox cache" note="Repeated answers that never reached a provider">
					{formatUsd(breakdown.savedUsd)}
				</Definition>
				<Definition term="Paid">{formatUsd(breakdown.costUsd)}</Definition>
			</DefinitionList>
		</section>
	</div>
{/if}
