<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import type { Component } from 'svelte';
	import type { SelectOption } from './form-options';

	// The control only. Put it in a FormField for a label, or pass aria-label.
	let {
		id,
		name,
		value = $bindable(''),
		options,
		placeholder = m.components_select(),
		prefix,
		icon: Icon,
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
		/** names the choice inside the control, where a label in front would break up a toolbar */
		prefix?: string;
		icon?: Component<{ class?: string }>;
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
		<span class="flex min-w-0 items-center gap-1.5">
			{#if Icon}<Icon class="text-muted-foreground" />{/if}
			<span class="truncate {selected ? 'text-foreground' : 'text-muted-foreground'}">
				{#if prefix}<span class="mr-1 text-muted-foreground">{prefix}</span>{/if}
				{selected?.label ?? placeholder}
			</span>
		</span>
	</Select.Trigger>
	<Select.Content class="max-h-72 p-1">
		{#each options as option (option.value)}
			<Select.Item value={option.value} label={option.label}>{option.label}</Select.Item>
		{/each}
	</Select.Content>
</Select.Root>
