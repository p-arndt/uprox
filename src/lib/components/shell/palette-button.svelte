<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { onMount } from 'svelte';

	let { onclick }: { onclick: () => void } = $props();

	// The server cannot know the platform, and a wrong guess would flash.
	let shortcut = $state('');
	onMount(() => {
		shortcut = /mac|iphone|ipad/i.test(navigator.userAgent) ? '⌘K' : 'Ctrl K';
	});
</script>

<button
	type="button"
	{onclick}
	class="flex h-8 w-full items-center justify-between rounded-lg bg-raised px-2.5 text-muted-foreground shadow-xs ring-1 ring-foreground/10 hover:text-foreground hover:ring-foreground/20"
>
	{m.components_go_to_page()}
	<kbd class="text-xs">{shortcut}</kbd>
</button>
