<script lang="ts">
	import type { Snippet } from 'svelte';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { seriesColours } from '#lib/features/usage/colors.ts';
	import type { UsageDimension } from '#lib/features/usage/group.ts';
	import type { DimensionUsageRow, UsageAnalysis } from '#lib/features/usage/types.ts';
	import { latest, type UsageView } from '#lib/features/usage/view.svelte.ts';
	import { normalizeUsageView, USAGE_VIEWS } from '#lib/features/usage/views.ts';
	import UsageComposition from './usage-composition.svelte';
	import UsageDetailTable from './usage-detail-table.svelte';
	import UsageModelEfficiency from './usage-model-efficiency.svelte';
	import UsageMovers from './usage-movers.svelte';
	import UsagePeakHours from './usage-peak-hours.svelte';
	import UsagePerformance from './usage-performance.svelte';
	import UsageStreamedPanel from './usage-streamed-panel.svelte';
	import UsageTokenTypes from './usage-token-types.svelte';

	let {
		analysis,
		view,
		comparedWith,
		rowLabel,
		requestsHref
	}: {
		analysis: UsageAnalysis;
		view: UsageView;
		comparedWith: string;
		rowLabel?: Snippet<[DimensionUsageRow, UsageDimension]>;
		requestsHref?: (row: DimensionUsageRow) => string | null;
	} = $props();

	const movers = latest(() => analysis.movers);
	const donuts = latest(() => analysis.donuts);
	const efficiency = latest(() => analysis.efficiency);
	const meters = latest(() => analysis.meters);
	const rhythm = latest(() => analysis.rhythm);
	const performance = latest(() => analysis.performance);
	const colours = $derived(seriesColours(analysis.groupBy, analysis.grouped.series));
</script>

<Tabs.Root
	bind:value={() => view.tab, (key) => view.setTab(normalizeUsageView(key))}
	class="min-w-0 gap-5"
>
	<div class="overflow-x-auto overflow-y-hidden border-b">
		<Tabs.List variant="line" class="h-10! gap-4 p-0" aria-label={m.usage_ways_to_look()}>
			{#each USAGE_VIEWS as tab (tab.key)}
				<Tabs.Trigger
					value={tab.key}
					class="h-10 flex-none rounded-none px-0.5 group-data-[orientation=horizontal]/tabs:after:bottom-0"
				>
					{tab.label()}
				</Tabs.Trigger>
			{/each}
		</Tabs.List>
	</div>

	<Tabs.Content value="breakdown">
		<UsageDetailTable
			rows={analysis.breakdown}
			dim={analysis.groupBy}
			{colours}
			total={analysis.totals.costUsd}
			{rowLabel}
			{requestsHref}
			truncated={analysis.breakdownTruncated}
			limit={analysis.breakdownLimit}
		/>
	</Tabs.Content>
	<Tabs.Content value="peaks">
		<UsageStreamedPanel state={rhythm.current} failure={m.usage_panel_failed_peaks()}>
			{#snippet children(value)}
				{#if value}
					<UsagePeakHours rhythm={value} metric={view.metric} window={analysis.window} />
				{/if}
			{/snippet}
		</UsageStreamedPanel>
	</Tabs.Content>
	<Tabs.Content value="speed">
		<UsageStreamedPanel state={performance.current} failure={m.usage_panel_failed_speed()}>
			{#snippet children(value)}
				{#if value}<UsagePerformance performance={value} totals={analysis.totals} />{/if}
			{/snippet}
		</UsageStreamedPanel>
	</Tabs.Content>
	<Tabs.Content value="changes">
		<UsageStreamedPanel state={movers.current} failure={m.usage_panel_failed_changes()}>
			{#snippet children(value)}
				<UsageMovers movers={value} dim={analysis.groupBy} {comparedWith} />
			{/snippet}
		</UsageStreamedPanel>
	</Tabs.Content>
	<Tabs.Content value="composition">
		<UsageStreamedPanel state={donuts.current} failure={m.usage_panel_failed_composition()}>
			{#snippet children(value)}
				<UsageComposition panels={value} total={analysis.totals.costUsd} />
			{/snippet}
		</UsageStreamedPanel>
	</Tabs.Content>
	<Tabs.Content value="efficiency">
		<UsageStreamedPanel state={efficiency.current} failure={m.usage_panel_failed_efficiency()}>
			{#snippet children(value)}<UsageModelEfficiency rows={value} />{/snippet}
		</UsageStreamedPanel>
	</Tabs.Content>
	<Tabs.Content value="types">
		<UsageStreamedPanel state={meters.current} failure={m.usage_panel_failed_types()}>
			{#snippet children(value)}
				{#if value}<UsageTokenTypes breakdown={value} />{/if}
			{/snippet}
		</UsageStreamedPanel>
	</Tabs.Content>
</Tabs.Root>
