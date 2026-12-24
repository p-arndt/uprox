<script lang="ts">
	import { untrack } from 'svelte';
	import { Checkbox as CheckboxPrimitive } from 'bits-ui';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import type { SelectOption } from './form-options';

	let {
		name,
		legend,
		options,
		selected
	}: {
		/** checked values post under it, read with formData.getAll */
		name: string;
		legend: string;
		options: SelectOption[];
		/** checked at first */
		selected: string[];
	} = $props();

	let value = $state(untrack(() => [...selected]));
	const id = $props.id();
</script>

<CheckboxPrimitive.Group {name} bind:value aria-labelledby="{id}-legend">
	<p id="{id}-legend" class="mb-1.5 font-medium">{legend}</p>
	<div class="grid gap-x-6 sm:grid-cols-2">
		{#each options as option (option.value)}
			<label
				for="{id}-{option.value}"
				class="flex min-h-8 items-center gap-2.5 pointer-coarse:min-h-11"
			>
				<Checkbox id="{id}-{option.value}" value={option.value} />
				{option.label}
			</label>
		{/each}
	</div>
</CheckboxPrimitive.Group>
