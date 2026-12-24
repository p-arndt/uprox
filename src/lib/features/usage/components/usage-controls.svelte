<script lang="ts">
	import SelectField from '#lib/components/form/select-field.svelte';
	import {
		FILTERABLE_DIMENSIONS,
		isDerivedDimension,
		USAGE_DIMENSIONS,
		type UsageDimension,
		type UsageFilterOptions
	} from '#lib/features/usage/group.ts';
	import type { UsageAnalysis } from '#lib/features/usage/types.ts';
	import type { UsageView } from '#lib/features/usage/view.svelte.ts';
	import UsageFilterPicker from './usage-filter-picker.svelte';
	import UsageRangePicker from './usage-range-picker.svelte';

	let {
		analysis,
		view,
		options
	}: {
		analysis: UsageAnalysis;
		view: UsageView;
		/** undefined while they load */
		options: UsageFilterOptions | undefined;
	} = $props();

	const id = $props.id();

	// A dimension with one value is a label, not an analysis. The one in use stays, or it
	// could not be left again.
	const inUse = $derived([analysis.groupBy, ...analysis.filters.map((f) => f.dim)]);
	const dims = $derived(
		USAGE_DIMENSIONS.filter(
			({ key }) =>
				analysis.dimensions.includes(key) &&
				(inUse.includes(key) ||
					isDerivedDimension(key) ||
					!options ||
					(options[key]?.length ?? 0) > 1)
		)
	);
	const filterable = $derived(dims.filter((d) => FILTERABLE_DIMENSIONS.includes(d.key)));
</script>

<UsageRangePicker
	ranges={analysis.ranges}
	range={analysis.range}
	hrefWith={view.hrefWith}
	customFrom={analysis.customFrom}
	customTo={analysis.customTo}
	onApplyCustom={view.applyCustom}
/>
<div class="flex items-center gap-2 sm:ml-1">
	<label for="{id}-group" class="shrink-0 text-muted-foreground">Group by</label>
	<SelectField
		id="{id}-group"
		value={analysis.groupBy}
		options={dims.map((d) => ({ value: d.key, label: d.label }))}
		onValueChange={(value) => view.setGroupBy(value as UsageDimension)}
		class="w-40 max-sm:flex-1"
	/>
</div>
{#if filterable.length}
	<UsageFilterPicker
		filters={analysis.filters}
		{options}
		dims={filterable}
		onFilters={view.setFilters}
	/>
{/if}
