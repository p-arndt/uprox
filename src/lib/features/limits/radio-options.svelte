<script lang="ts">
	import * as RadioGroup from '$lib/components/ui/radio-group/index.js';
	import type { SelectOption } from '$lib/components/form/form-options';

	let {
		value = $bindable(),
		options,
		labelledby,
		describedby
	}: {
		value: string;
		options: SelectOption[];
		labelledby: string;
		describedby?: string;
	} = $props();

	const id = $props.id();
</script>

<RadioGroup.Root
	bind:value
	orientation="horizontal"
	aria-labelledby={labelledby}
	aria-describedby={describedby}
	class="flex flex-wrap gap-x-6 gap-y-0"
>
	{#each options as option (option.value)}
		<label
			for="{id}-{option.value}"
			class="flex min-h-9 items-center gap-2 pointer-coarse:min-h-11"
		>
			<RadioGroup.Item id="{id}-{option.value}" value={option.value} />
			{option.label}
		</label>
	{/each}
</RadioGroup.Root>
