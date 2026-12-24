<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		title,
		description,
		children
	}: {
		/** what is missing, e.g. "No tokens yet" */
		title: string;
		/** what to do about it */
		description?: string;
		/** the action that fills the page */
		children?: Snippet;
	} = $props();
</script>

<div class="py-6">
	<p class="text-base font-semibold">{title}</p>
	{#if description}
		<p class="mt-1 max-w-[60ch] text-muted-foreground">{description}</p>
	{/if}
	{#if children}
		<div class="mt-5 flex flex-wrap items-center gap-2">{@render children()}</div>
	{/if}
</div>
