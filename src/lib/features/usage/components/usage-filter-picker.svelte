<script lang="ts">
	import {
		addFilterValue,
		dimensionLabel,
		filterText,
		removeFilterValue,
		valueHint,
		valueLabel,
		type UsageDimension,
		type UsageFilter,
		type UsageFilterOptions
	} from '#lib/features/usage/group.ts';
	import FilterMenu from './filter-menu.svelte';

	let {
		filters,
		options,
		dims,
		onFilters
	}: {
		filters: UsageFilter[];
		/** undefined while they load */
		options: UsageFilterOptions | undefined;
		/** what can be filtered here */
		dims: { key: UsageDimension }[];
		onFilters: (next: UsageFilter[]) => void;
	} = $props();

	const facets = $derived(
		dims.map(({ key }) => {
			const text = filterText(key);
			return {
				key,
				label: dimensionLabel(key),
				search: text?.search() ?? '',
				empty: text?.empty() ?? '',
				options: options?.[key]?.map((o) => ({
					value: o.value,
					label: valueLabel(key, o.value, o.label),
					hint: valueHint(key, o.value, o.hint)
				})),
				selected: filters.find((f) => f.dim === key)?.values ?? []
			};
		})
	);

	const toggle = (dim: UsageDimension, value: string) =>
		onFilters(
			filters.some((f) => f.dim === dim && f.values.includes(value))
				? removeFilterValue(filters, dim, value)
				: addFilterValue(filters, dim, value)
		);
</script>

<FilterMenu {facets} ontoggle={toggle} />
