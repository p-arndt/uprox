<script lang="ts">
	import type { Column } from '#lib/components/data/data-table.ts';
	import DataTable from '#lib/components/data/data-table.svelte';
	import { formatCost } from '#lib/features/requests/money.ts';
	import { projectColours } from '#lib/components/brand/project-colours.ts';
	import { dimensionLabel, type UsageDimension } from '#lib/features/usage/group.ts';
	import type { UsageMover } from '#lib/features/usage/types.ts';
	import UsageRowMark from './usage-row-mark.svelte';
	import UsageRowName from './usage-row-name.svelte';

	let {
		movers,
		dim,
		comparedWith
	}: {
		movers: UsageMover[];
		dim: UsageDimension;
		/** the previous window's exact dates */
		comparedWith: string;
	} = $props();

	const marks = $derived(projectColours(movers.map((m) => m.label)));
	const largest = $derived(Math.max(0, ...movers.map((m) => Math.abs(m.deltaUsd))));
	const signed = (value: number) => `${value > 0 ? '+' : '−'}${formatCost(Math.abs(value))}`;

	function percent(m: UsageMover): string {
		if (m.isNew) return 'New';
		if (m.isGone) return 'Stopped';
		if (m.deltaPct === null) return '—';
		return `${m.deltaPct > 0 ? '+' : '−'}${Math.abs(m.deltaPct).toFixed(0)}%`;
	}

	const columns = $derived<Column<UsageMover>[]>([
		{ key: 'name', label: dimensionLabel(dim), cell: name },
		{ key: 'before', label: 'Before', text: (m) => formatCost(m.previousUsd), numeric: true },
		{ key: 'now', label: 'Now', text: (m) => formatCost(m.currentUsd), numeric: true },
		{ key: 'change', label: 'Change', text: (m) => signed(m.deltaUsd), numeric: true },
		{ key: 'percent', label: 'In percent', text: percent, numeric: true },
		{ key: 'bar', label: 'Less or more', cell: bar, class: 'w-56 rows:hidden' }
	]);
</script>

{#snippet name(m: UsageMover)}
	<span class="flex min-w-0 items-center gap-2.5">
		<UsageRowMark {dim} value={m.key} label={m.label} colour={marks.get(m.label)} />
		<UsageRowName {dim} value={m.key} label={m.label} />
	</span>
{/snippet}
<!-- Direction is the side of the middle line, not a colour: a rise is not an error. -->
{#snippet bar(m: UsageMover)}
	{const width = $derived(largest > 0 ? (Math.abs(m.deltaUsd) / largest) * 50 : 0)}
	<span class="relative block h-4" aria-hidden="true">
		<span class="absolute inset-y-0 left-1/2 w-px bg-edge"></span>
		<span
			class="absolute top-1 h-2 bg-primary {m.deltaUsd > 0 ? 'rounded-r-full' : 'rounded-l-full'}"
			style:width="{width}%"
			style:left={m.deltaUsd > 0 ? '50%' : undefined}
			style:right={m.deltaUsd > 0 ? undefined : '50%'}
		></span>
	</span>
{/snippet}

{#if movers.length}
	<p class="mb-3 text-muted-foreground">
		The largest changes in spend against {comparedWith}.
	</p>
	<DataTable caption="Changes in spend" {columns} rows={movers} rowKey={(m) => m.key} />
{:else}
	<p class="text-muted-foreground">Spend did not change against {comparedWith}.</p>
{/if}
