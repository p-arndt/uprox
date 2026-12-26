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
	spacing={0.5}
	aria-label={label}
	bind:value={() => value, (next) => next && next !== value && onchange(next as V)}
	class="h-9 rounded-lg bg-foreground/5 p-0.5 pointer-coarse:h-12 {className}"
>
	{#each options as option (option.value)}
		<ToggleGroup.Item
			value={option.value}
			class="h-8 rounded-md px-3 text-muted-foreground hover:bg-transparent data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-xs data-[state=on]:ring-1 data-[state=on]:ring-foreground/10 dark:data-[state=on]:bg-foreground/15 pointer-coarse:h-11"
		>
			{option.label}
		</ToggleGroup.Item>
	{/each}
</ToggleGroup.Root>
