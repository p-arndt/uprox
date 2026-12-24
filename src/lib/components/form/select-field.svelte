<script lang="ts">
	import * as Select from '$lib/components/ui/select/index.js';
	import type { SelectOption } from './form-options';

	// The control only. Put it in a FormField for a label, or pass aria-label.
	let {
		id,
		name,
		value = $bindable(''),
		options,
		placeholder = 'Select',
		disabled = false,
		onValueChange,
		class: className = 'w-full',
		...aria
	}: {
		id?: string;
		/** submits with the form under this name */
		name?: string;
		value?: string;
		options: SelectOption[];
		placeholder?: string;
		disabled?: boolean;
		onValueChange?: (value: string) => void;
		class?: string;
		'aria-label'?: string;
		'aria-describedby'?: string;
		'aria-invalid'?: true;
	} = $props();

	const selected = $derived(options.find((o) => o.value === value));
</script>

<Select.Root type="single" {name} {disabled} bind:value {onValueChange}>
	<Select.Trigger {id} {...aria} class={className}>
		<span class="truncate {selected ? '' : 'text-muted-foreground'}">
			{selected?.label ?? placeholder}
		</span>
	</Select.Trigger>
	<Select.Content class="max-h-72 p-1">
		{#each options as option (option.value)}
			<Select.Item value={option.value} label={option.label}>{option.label}</Select.Item>
		{/each}
	</Select.Content>
</Select.Root>
