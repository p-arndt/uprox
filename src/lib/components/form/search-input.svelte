<script lang="ts">
	import { Input } from '#lib/components/ui/input/index.js';
	import Search from '@lucide/svelte/icons/search';

	let {
		value = $bindable(''),
		label,
		placeholder = label,
		class: className = 'w-full sm:w-64'
	}: {
		value?: string;
		/** says what is searched: "Search tokens" */
		label: string;
		placeholder?: string;
		class?: string;
	} = $props();
</script>

<div class="relative {className}">
	<Search
		class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
		aria-hidden="true"
	/>
	<Input type="search" bind:value {placeholder} class="toolbar-control pl-8" aria-label={label} />
</div>
