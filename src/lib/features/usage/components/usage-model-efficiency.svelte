<script lang="ts">
	import * as Card from '#lib/components/ui/card/index.js';
	import type { ModelEfficiency } from '#lib/features/usage/types.ts';
	import { formatUsd, formatTokens, formatCount, formatPct } from '#lib/format.ts';
	import { priceExtreme, priceExtremes } from '#lib/features/usage/efficiency.ts';
	import { createTableState } from '#lib/state/table.svelte.ts';
	import * as Table from '#lib/components/ui/table/index.js';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';

	// Per-model unit economics: the table behind "should we switch models".
	//
	// Total spend already has a home in the detail table; what's missing there is
	// the *rate*. A model can dominate the bill simply by being used most, which
	// says nothing about whether it's expensive per unit of work.

	let { rows }: { rows: ModelEfficiency[] } = $props();

	type SortKey =
		'model' | 'costPer1kTokens' | 'costPerRequest' | 'outputRatio' | 'cache' | 'p95' | 'cost';

	const COLUMNS: { key: SortKey; label: string; numeric: boolean; hint?: string }[] = [
		{ key: 'model', label: 'Model', numeric: false },
		{ key: 'cost', label: 'Spend', numeric: true },
		{
			key: 'costPer1kTokens',
			label: '$ / 1K tok',
			numeric: true,
			hint: 'Unit price across input + output — the comparable figure between models'
		},
		{ key: 'costPerRequest', label: '$ / req', numeric: true },
		{
			key: 'outputRatio',
			label: 'out:in',
			numeric: true,
			hint: 'Output ÷ input tokens. A cheap model that answers at twice the length is not cheaper.'
		},
		{
			key: 'cache',
			label: 'Cache',
			numeric: true,
			hint: 'Share of input served from the prompt cache'
		},
		{ key: 'p95', label: 'p95', numeric: true, hint: '95th-percentile upstream latency' }
	];

	const byNumber =
		(f: (r: ModelEfficiency) => number) => (a: ModelEfficiency, b: ModelEfficiency) =>
			f(a) - f(b);

	const table = createTableState<ModelEfficiency>({
		rows: () => rows,
		sorters: {
			model: (a, b) => a.model.toLowerCase().localeCompare(b.model.toLowerCase()),
			cost: byNumber((r) => r.costUsd),
			costPer1kTokens: byNumber((r) => r.costPer1kTokens),
			costPerRequest: byNumber((r) => r.costPerRequest),
			outputRatio: byNumber((r) => r.outputRatio ?? -1),
			cache: byNumber((r) => r.cacheReadShare),
			p95: byNumber((r) => r.latencyP95 ?? -1)
		},
		initialSort: 'costPer1kTokens',
		initialDir: 'desc',
		dirFor: (key) => (key === 'model' ? 'asc' : 'desc')
	});

	// Cheapest and dearest unit price, so the extremes are findable at a glance
	// without reading every row. Only meaningful with something to compare.
	const extremes = $derived(priceExtremes(rows));
	const EXTREME_CLASS = { cheapest: 'text-emerald-500', dearest: 'text-destructive', none: '' };
</script>

<section class="space-y-3">
	<div class="space-y-1 px-1">
		<Card.Title>Model efficiency</Card.Title>
		<Card.Description>
			Unit economics per model — what each one costs per unit of work, rather than in total.
		</Card.Description>
	</div>
	{#if rows.length === 0}
		<p class="py-6 text-center text-sm text-muted-foreground">No model traffic in this window.</p>
	{:else}
		<div class="data-table">
			<Table.Root class="min-w-[46rem] text-sm">
				<Table.Header>
					<Table.Row class="hover:bg-transparent">
						{#each COLUMNS as c (c.key)}
							<Table.Head
								scope="col"
								data-numeric={c.numeric || undefined}
								title={c.hint}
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
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each table.visible as r (r.model)}
						<Table.Row class="hover:bg-muted/40">
							<Table.Cell>
								<span class="flex min-w-0 items-baseline gap-2">
									<span class="truncate font-mono text-[13px] font-medium" title={r.model}>
										{r.model}
									</span>
									{#if r.provider}
										<span class="shrink-0 text-xs text-muted-foreground">{r.provider}</span>
									{/if}
								</span>
								<span class="mono-data text-muted-foreground">
									{formatCount(r.requests)} req · {formatTokens(r.inputTokens + r.outputTokens)} tok
								</span>
							</Table.Cell>
							<Table.Cell data-numeric>{formatUsd(r.costUsd)}</Table.Cell>
							<Table.Cell data-numeric class="font-semibold">
								<span class={EXTREME_CLASS[priceExtreme(r.costPer1kTokens, extremes) ?? 'none']}>
									{formatUsd(r.costPer1kTokens)}
								</span>
							</Table.Cell>
							<Table.Cell data-numeric>{formatUsd(r.costPerRequest)}</Table.Cell>
							<Table.Cell data-numeric>
								{r.outputRatio === null ? '—' : r.outputRatio.toFixed(2)}
							</Table.Cell>
							<Table.Cell data-numeric>
								{r.cacheReadShare > 0 ? formatPct(r.cacheReadShare, 0) : '—'}
							</Table.Cell>
							<Table.Cell data-numeric>
								{r.latencyP95 === null ? '—' : `${(r.latencyP95 / 1000).toFixed(2)}s`}
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>
		{#if extremes.cheapest !== null}
			<p class="px-1 text-xs text-muted-foreground">
				Cheapest and dearest unit price are highlighted. Compare
				<span class="font-medium">$ / 1K tok</span> alongside
				<span class="font-medium">out:in</span> — a low rate with a high output ratio can still cost more
				per answer.
			</p>
		{/if}
	{/if}
</section>
