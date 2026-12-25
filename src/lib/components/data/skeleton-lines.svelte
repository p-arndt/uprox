<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	// Stands in for text of the same line height, so nothing moves when it arrives.
	let { lines = 3 }: { lines?: number } = $props();

	const WIDTHS = ['w-3/4', 'w-1/2', 'w-2/3', 'w-2/5'];
</script>

<div role="status" class="w-full">
	<span class="sr-only">{m.components_loading()}</span>
	{#each { length: lines }, i (i)}
		<div class="flex h-5 items-center" aria-hidden="true">
			<div class="h-2.5 animate-pulse rounded-sm bg-border {WIDTHS[i % WIDTHS.length]}"></div>
		</div>
	{/each}
</div>
