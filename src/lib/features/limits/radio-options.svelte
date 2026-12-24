<script lang="ts">
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import type { SelectOption } from '#lib/components/form/form-options.ts';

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
	class="flex w-fit max-w-full flex-wrap gap-0.5 rounded-xl bg-muted p-1"
>
	{#each options as option (option.value)}
		<label
			for="{id}-{option.value}"
			class="relative flex min-h-8 items-center rounded-lg px-3 font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring has-data-checked:bg-background has-data-checked:text-foreground has-data-checked:shadow-sm pointer-coarse:min-h-11"
		>
			<!-- Still a radio for the keyboard and screen readers, drawn as a segment. -->
			<RadioGroup.Item
				id="{id}-{option.value}"
				value={option.value}
				class="absolute size-px border-0 opacity-0"
			/>
			{option.label}
		</label>
	{/each}
</RadioGroup.Root>
