<script lang="ts">
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import UsageRangePicker from '#lib/features/usage/components/usage-range-picker.svelte';
	import UsageAnalysisToolbar from '#lib/features/usage/components/usage-analysis-toolbar.svelte';
	import type { UsageAnalysis } from '#lib/features/usage/types.ts';
	import type { UsageFilterOptions } from '#lib/features/usage/group.ts';
	import type { ResolvedPathname } from '$app/types';
	import { latest, type UsageView } from '#lib/features/usage/view.svelte.ts';
	import Download from '@lucide/svelte/icons/download';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';

	// The cost-analysis command bar, shared by the usage, project and token
	// pages: window, grouping and filters on the left, refresh (and export, where
	// the page offers one) on the right.

	let {
		analysis,
		view,
		exportPath
	}: {
		analysis: UsageAnalysis;
		view: UsageView;
		/** the page's resolved CSV export endpoint; omit to hide the export menu */
		exportPath?: ResolvedPathname;
	} = $props();

	// the picker values stream in after first paint
	const filterOptions = latest(() => analysis.filterOptions);
</script>

<!-- One row of h-8 controls on the page background. It sticks under the 48px
     top bar because every panel below renders the choices made here: the page is
     a loop of "change the window, read the result", and that loop breaks the
     moment the controls scroll away. The negative margins let the opaque band
     bleed to the padding edge so content passing underneath is covered. -->
<div class="sticky top-12 z-10 -mx-4 bg-background px-4 py-2 sm:-mx-6 sm:px-6">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<div class="flex flex-wrap items-center gap-2">
			<UsageRangePicker
				ranges={analysis.ranges}
				range={analysis.range}
				hrefWith={view.hrefWith}
				customFrom={analysis.customFrom}
				customTo={analysis.customTo}
				onApplyCustom={view.applyCustom}
			/>
			<UsageAnalysisToolbar
				groupBy={analysis.groupBy}
				filters={analysis.filters}
				dimensions={analysis.dimensions}
				options={filterOptions.current?.value ?? ({} as UsageFilterOptions)}
				optionsPending={filterOptions.current === undefined}
				onGroupBy={view.setGroupBy}
				onFilters={view.setFilters}
			/>
		</div>
		<div class="flex shrink-0 items-center gap-2">
			<Button
				variant="ghost"
				size="icon"
				class="size-8 rounded-lg"
				onclick={view.refresh}
				disabled={view.refreshing}
				aria-label="Refresh usage"
			>
				<RefreshCw class="size-4 {view.refreshing ? 'animate-spin' : ''}" />
			</Button>
			{#if exportPath}
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<Button {...props} variant="outline" size="sm" class="gap-1.5 rounded-lg">
								<Download class="size-4" />
								Export
							</Button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content align="end">
						<DropdownMenu.Item>
							{#snippet child({ props })}
								<a {...props} href={view.exportHref(exportPath, 'breakdown')} download>
									Breakdown (CSV)
								</a>
							{/snippet}
						</DropdownMenu.Item>
						<DropdownMenu.Item>
							{#snippet child({ props })}
								<a {...props} href={view.exportHref(exportPath, 'timeseries')} download>
									Time series (CSV)
								</a>
							{/snippet}
						</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			{/if}
		</div>
	</div>
</div>
