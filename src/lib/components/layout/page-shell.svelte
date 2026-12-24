<script lang="ts">
	import type { Snippet } from 'svelte';

	// Pages are left-aligned, not centred, so the left edge stays put between pages of
	// different width.
	let {
		width = 'default',
		children
	}: {
		/** narrow: forms and reading. default: tables. wide: charts and request logs. */
		width?: 'narrow' | 'default' | 'wide';
		children: Snippet;
	} = $props();

	const WIDTHS = { narrow: 'max-w-2xl', default: 'max-w-6xl', wide: 'max-w-[100rem]' } as const;
</script>

<div class="flex w-full flex-col gap-10 {WIDTHS[width]}">
	{@render children()}
</div>
