<script lang="ts">
	import type { ResolvedPathname } from '$app/types';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import {
		countFilterValues,
		dimensionLabel,
		removeFilterValue,
		valueLabel,
		type UsageDimension,
		type UsageFilterOptions
	} from '#lib/features/usage/group.ts';
	import type { UsageAnalysis } from '#lib/features/usage/types.ts';
	import { latest, type UsageView } from '#lib/features/usage/view.svelte.ts';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import FilterChip from './filter-chip.svelte';
	import UsageControls from './usage-controls.svelte';
	import UsageExportMenu from './usage-export-menu.svelte';

	let {
		analysis,
		view,
		exportPath
	}: { analysis: UsageAnalysis; view: UsageView; exportPath?: ResolvedPathname } = $props();

	const loaded = latest(() => analysis.filterOptions);
	// The options of the range before still name most values, so labels do not flash.
	let options = $state.raw<UsageFilterOptions>();
	$effect(() => {
		if (loaded.current && !loaded.current.failed) options = loaded.current.value;
	});

	const count = $derived(countFilterValues(analysis.filters));
	const nameOf = (dim: UsageDimension, value: string) =>
		valueLabel(dim, value, options?.[dim]?.find((o) => o.value === value)?.label ?? '…');
</script>

{#snippet chips()}
	{#each analysis.filters as filter (filter.dim)}
		{#each filter.values as value (value)}
			<FilterChip
				name={dimensionLabel(filter.dim)}
				value={nameOf(filter.dim, value)}
				onremove={() => view.setFilters(removeFilterValue(analysis.filters, filter.dim, value))}
			/>
		{/each}
	{/each}
	{#if count}
		<Button variant="ghost" size="sm" onclick={() => view.setFilters([])}>
			{m.usage_clear_filters()}
		</Button>
	{/if}
{/snippet}

<div class="flex items-start gap-2 border-b bg-background py-3">
	<div class="flex min-w-0 flex-1 flex-wrap items-center gap-2 max-sm:hidden">
		<UsageControls {analysis} {view} {options} />
		{@render chips()}
	</div>
	<div class="min-w-0 flex-1 sm:hidden">
		<Sheet.Root>
			<Sheet.Trigger>
				{#snippet child({ props })}
					<Button
						{...props}
						variant="outline"
						class="max-w-full border-edge pointer-coarse:min-h-11"
					>
						<span class="truncate">{m.usage_range_and_filters()}{count ? ` (${count})` : ''}</span>
					</Button>
				{/snippet}
			</Sheet.Trigger>
			<Sheet.Content
				side="bottom"
				class="max-h-[85dvh] overflow-y-auto rounded-t-xl px-4 pt-5 pb-8"
			>
				<Sheet.Title class="text-base font-semibold">{m.usage_range_and_filters()}</Sheet.Title>
				<Sheet.Description class="sr-only">{m.usage_changes_apply()}</Sheet.Description>
				<div class="mt-4 grid gap-3">
					<UsageControls {analysis} {view} {options} />
					<div class="flex flex-wrap items-center gap-2">{@render chips()}</div>
				</div>
			</Sheet.Content>
		</Sheet.Root>
	</div>
	{#if exportPath}<UsageExportMenu {view} {exportPath} />{/if}
	<Button
		variant="outline"
		size="icon"
		class="border-edge"
		aria-label={m.usage_refresh()}
		title={m.usage_refresh()}
		aria-disabled={view.refreshing}
		onclick={view.refresh}
	>
		<RefreshCw class={view.refreshing ? 'animate-spin' : ''} />
	</Button>
</div>
