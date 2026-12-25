<script lang="ts">
	import type { Column } from '#lib/components/data/data-table.ts';
	import DataTable from '#lib/components/data/data-table.svelte';
	import { formatUsdFixed } from '#lib/format.ts';
	import { projectColours } from '#lib/components/brand/project-colours.ts';
	import { m } from '#lib/paraglide/messages.js';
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

	const marks = $derived(projectColours(movers.map((mover) => mover.label)));
	const largest = $derived(Math.max(0, ...movers.map((mover) => Math.abs(mover.deltaUsd))));
	const signed = (value: number) => `${value > 0 ? '+' : '−'}${formatUsdFixed(Math.abs(value))}`;

	function percent(mover: UsageMover): string {
		if (mover.isNew) return m.usage_mover_new();
		if (mover.isGone) return m.usage_mover_stopped();
		if (mover.deltaPct === null) return '—';
		return `${mover.deltaPct > 0 ? '+' : '−'}${Math.abs(mover.deltaPct).toFixed(0)}%`;
	}

	const columns = $derived<Column<UsageMover>[]>([
		{ key: 'name', label: dimensionLabel(dim), cell: name },
		{
			key: 'before',
			label: m.usage_before(),
			text: (mover) => formatUsdFixed(mover.previousUsd),
			numeric: true
		},
		{
			key: 'now',
			label: m.usage_now(),
			text: (mover) => formatUsdFixed(mover.currentUsd),
			numeric: true
		},
		{
			key: 'change',
			label: m.usage_change(),
			text: (mover) => signed(mover.deltaUsd),
			numeric: true
		},
		{ key: 'percent', label: m.usage_in_percent(), text: percent, numeric: true },
		{ key: 'bar', label: m.usage_less_or_more(), cell: bar, class: 'w-56 rows:hidden' }
	]);
</script>

{#snippet name(mover: UsageMover)}
	<span class="flex min-w-0 items-center gap-2.5">
		<UsageRowMark {dim} value={mover.key} label={mover.label} colour={marks.get(mover.label)} />
		<UsageRowName {dim} value={mover.key} label={mover.label} />
	</span>
{/snippet}
<!-- Direction is the side of the middle line, not a colour: a rise is not an error. -->
{#snippet bar(mover: UsageMover)}
	{const width = $derived(largest > 0 ? (Math.abs(mover.deltaUsd) / largest) * 50 : 0)}
	<span class="relative block h-4" aria-hidden="true">
		<span class="absolute inset-y-0 left-1/2 w-px bg-edge"></span>
		<span
			class="absolute top-1 h-2 bg-primary {mover.deltaUsd > 0
				? 'rounded-r-full'
				: 'rounded-l-full'}"
			style:width="{width}%"
			style:left={mover.deltaUsd > 0 ? '50%' : undefined}
			style:right={mover.deltaUsd > 0 ? undefined : '50%'}
		></span>
	</span>
{/snippet}

{#if movers.length}
	<p class="mb-3 text-muted-foreground">
		{m.usage_movers_intro({ compared: comparedWith })}
	</p>
	<DataTable
		caption={m.usage_movers_caption()}
		{columns}
		rows={movers}
		rowKey={(mover) => mover.key}
	/>
{:else}
	<p class="text-muted-foreground">{m.usage_movers_none({ compared: comparedWith })}</p>
{/if}
