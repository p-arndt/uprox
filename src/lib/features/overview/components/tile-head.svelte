<script lang="ts">
	import type { Component, Snippet } from 'svelte';

	let {
		title,
		icon: Icon,
		meta,
		actions
	}: {
		title: string;
		icon?: Component<{ class?: string }>;
		/** quiet text on the right; ignored when `actions` is given */
		meta?: string;
		actions?: Snippet;
	} = $props();
</script>

<header class="flex min-w-0 items-center justify-between gap-3">
	<h2 class="flex min-w-0 items-center gap-2 text-sm font-medium text-muted-foreground">
		{#if Icon}<Icon class="size-4 shrink-0" />{/if}
		<span class="truncate">{title}</span>
	</h2>
	{#if actions}
		{@render actions()}
	{:else if meta}
		<span class="shrink-0 text-xs text-muted-foreground">{meta}</span>
	{/if}
</header>
