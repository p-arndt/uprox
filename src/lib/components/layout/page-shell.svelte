<script lang="ts">
	import type { Snippet } from 'svelte';

	// Centred, so a large screen has its free room on both sides. Every page but a plain form
	// has the same frame, which keeps the left edge in place from one page to the next.
	let {
		width = 'wide',
		children
	}: {
		/** narrow: forms and reading. wide: everything else. */
		width?: 'narrow' | 'wide';
		children: Snippet;
	} = $props();

	const WIDTHS = { narrow: 'max-w-2xl', wide: 'max-w-[100rem]' } as const;
</script>

<div class="mx-auto flex w-full flex-col gap-10 {WIDTHS[width]}">
	{@render children()}
</div>
