<script lang="ts">
	import type { Snippet } from 'svelte';

	/** Holds {@link Definition} items: the facts of one thing, label left and value right. */
	let { children }: { children: Snippet } = $props();
</script>

<dl class="grid gap-x-6 gap-y-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-y-2.5">
	{@render children()}
</dl>
