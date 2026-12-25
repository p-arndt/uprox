<script lang="ts">
	import type { Column } from '#lib/components/data/data-table.ts';
	import DataTable from '#lib/components/data/data-table.svelte';
	import DefinitionList from '#lib/components/data/definition-list.svelte';
	import Definition from '#lib/components/data/definition.svelte';
	import type { TokenMeterBreakdown } from '#lib/features/usage/meter-types.ts';
	import { cacheSavings, meterRows } from '#lib/features/usage/token-meters.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { formatPct, formatTokens, formatUsdFixed } from '#lib/format.ts';

	let { breakdown }: { breakdown: TokenMeterBreakdown } = $props();

	const rows = $derived(meterRows(breakdown.meters, breakdown.totalTokens));
	type Row = (typeof rows)[number];
	const saved = $derived(cacheSavings(breakdown));

	const columns = $derived<Column<Row>[]>([
		{ key: 'type', label: m.usage_type(), cell: type },
		{ key: 'tokens', label: m.usage_tokens(), text: (r) => formatTokens(r.tokens), numeric: true },
		{ key: 'share', label: m.usage_share(), text: (r) => formatPct(r.share), numeric: true },
		{ key: 'cost', label: m.usage_cost(), text: (r) => formatUsdFixed(r.costUsd), numeric: true }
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
	<p class="text-muted-foreground">{m.usage_empty_tokens()}</p>
{:else}
	<div class="grid gap-x-12 gap-y-8 xl:grid-cols-[minmax(0,1fr)_24rem]">
		<div class="min-w-0">
			<div class="mb-3 flex h-3 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
				{#each rows as row (row.key)}
					<div style:width="{row.share * 100}%" style:background-color={row.color}></div>
				{/each}
			</div>
			<DataTable
				caption={m.usage_tokens_by_type()}
				{columns}
				{rows}
				rowKey={(r) => r.key}
				collapse="sm"
				tall
			/>
		</div>
		<section aria-labelledby="cache-savings">
			<h3 id="cache-savings" class="mb-3 font-medium">{m.usage_saved_by_caching()}</h3>
			<DefinitionList>
				<Definition term={m.usage_without_caching()}>{formatUsdFixed(saved.listCost)}</Definition>
				<Definition term={m.usage_provider_cache()} note={m.usage_estimated_cached()}>
					{formatUsdFixed(breakdown.providerCacheSavedUsd)}
				</Definition>
				<Definition term={m.usage_uprox_cache()} note={m.usage_uprox_cache_note()}>
					{formatUsdFixed(breakdown.savedUsd)}
				</Definition>
				<Definition term={m.usage_paid()}>{formatUsdFixed(breakdown.costUsd)}</Definition>
			</DefinitionList>
		</section>
	</div>
{/if}
