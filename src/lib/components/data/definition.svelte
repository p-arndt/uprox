<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		term,
		note,
		children
	}: {
		term: string;
		/** where the value comes from, e.g. "Set by the organization" */
		note?: string;
		children: Snippet;
	} = $props();
</script>

<div class="sm:col-span-2 sm:grid sm:grid-cols-subgrid">
	<dt class="text-muted-foreground">{term}</dt>
	<dd class="min-w-0 break-words">
		{@render children()}
		{#if note}<span class="block text-xs text-muted-foreground">{note}</span>{/if}
	</dd>
</div>
