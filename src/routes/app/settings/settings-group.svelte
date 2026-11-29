<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cn } from '#lib/utils.js';

	// An inset group of rows, in the style of a system settings pane: a quiet
	// caption above, the rows in one card, and the fine print below it.

	let {
		title,
		footer,
		class: className,
		children
	}: {
		title?: string;
		/** the explanation that applies to the whole group */
		footer?: string | Snippet;
		class?: string;
		children: Snippet;
	} = $props();
</script>

<section class={cn('space-y-2', className)}>
	{#if title}
		<h3 class="px-4 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
			{title}
		</h3>
	{/if}
	<div class="divide-y overflow-hidden tile">
		{@render children()}
	</div>
	{#if footer}
		<div class="px-4 text-xs leading-relaxed text-muted-foreground">
			{#if typeof footer === 'string'}{footer}{:else}{@render footer()}{/if}
		</div>
	{/if}
</section>
