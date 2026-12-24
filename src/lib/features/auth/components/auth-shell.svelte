<script lang="ts">
	import type { Snippet } from 'svelte';
	import Wordmark from '$lib/components/brand/wordmark.svelte';

	// The frame and the sheet of the console, without its navigation, so signing in
	// fills in the frame instead of switching to another layout.
	let {
		title,
		description,
		children
	}: {
		title: string;
		description?: string | Snippet;
		children: Snippet;
	} = $props();
</script>

<div
	class="flex min-h-dvh flex-col bg-sidebar lg:grid lg:grid-cols-[14.5rem_minmax(0,1fr)] lg:grid-rows-[minmax(100dvh,auto)]"
>
	<div class="px-4 py-4 sm:px-6 lg:px-5.5 lg:pt-5"><Wordmark /></div>
	<main
		class="flex-1 bg-background px-4 pt-8 pb-16 sm:px-6 lg:my-2 lg:mr-2 lg:rounded-xl lg:px-10 lg:pt-[18dvh] lg:shadow-xs lg:ring-1 lg:ring-foreground/8 xl:pl-[16%]"
	>
		<div class="flex max-w-sm flex-col gap-6">
			<div>
				<h1 class="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
				{#if description}
					<p class="mt-1 text-muted-foreground">
						{#if typeof description === 'string'}{description}{:else}{@render description()}{/if}
					</p>
				{/if}
			</div>
			{@render children()}
		</div>
	</main>
</div>
