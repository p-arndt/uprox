<script lang="ts" generics="V extends string">
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.js';

	// One of a few choices, all visible. Longer lists go into a SelectField.
	let {
		label,
		value,
		options,
		onchange,
		class: className = ''
	}: {
		/** names the group for screen readers */
		label: string;
		value: V;
		options: readonly { value: V; label: string }[];
		onchange: (value: V) => void;
		class?: string;
	} = $props();
</script>

<!-- Choosing the active item again would clear a toggle group; one item always stays on. -->
<ToggleGroup.Root
	type="single"
	variant="outline"
	aria-label={label}
	bind:value={() => value, (next) => next && next !== value && onchange(next as V)}
	class="rounded-lg {className}"
>
	{#each options as option (option.value)}
		<ToggleGroup.Item
			value={option.value}
			class="h-9 border-edge px-3! font-normal text-muted-foreground data-[state=on]:font-medium data-[state=on]:text-foreground pointer-coarse:h-11"
		>
			{option.label}
		</ToggleGroup.Item>
	{/each}
</ToggleGroup.Root>
