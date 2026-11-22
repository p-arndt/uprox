<script lang="ts">
	import type { Snippet } from 'svelte';

	// Designed to sit in a divided strip: one tile holding several flat cells
	// separated by hairlines. Standalone use keeps its own tile surface.

	let {
		label,
		value,
		valueClass = 'text-[28px]',
		delta,
		wide = false,
		flat = false,
		children
	}: {
		label: string;
		/** the figure; omit and pass `children` to render a custom value */
		value?: string | number;
		/** override the value typography (e.g. 'text-lg' or a muted colour) */
		valueClass?: string;
		/** change indicator rendered on the value line, e.g. a delta pill */
		delta?: Snippet;
		/** spans two grid columns, for the lead cell of a strip */
		wide?: boolean;
		/** drop the tile surface, for cells inside a parent tile */
		flat?: boolean;
		/** custom value content, replacing the default number (e.g. with a status dot) */
		children?: Snippet;
	} = $props();
</script>

<div class={['min-w-0 p-4', !flat && 'tile', wide && 'col-span-2']}>
	<p class="text-xs text-muted-foreground">{label}</p>
	<div class="mt-1 flex items-baseline gap-2 whitespace-nowrap">
		{#if children}
			{@render children()}
		{:else}
			<span class="display-number leading-none {valueClass}">{value}</span>
		{/if}
		{#if delta}{@render delta()}{/if}
	</div>
</div>
