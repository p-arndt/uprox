<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		title,
		description,
		split = false,
		action,
		children
	}: {
		title: string;
		description?: string | Snippet;
		/** heading on the left, content on the right; for settings and forms */
		split?: boolean;
		action?: Snippet;
		children: Snippet;
	} = $props();

	const id = $props.id();
</script>

<section
	aria-labelledby={id}
	class="border-t pt-5 {split
		? 'grid gap-x-10 gap-y-5 xl:grid-cols-[16rem_minmax(0,1fr)] xl:gap-x-16'
		: ''}"
>
	<div class="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 {split ? '' : 'mb-4'}">
		<div class="min-w-0">
			<h2 {id} class="text-lg font-semibold tracking-tight">{title}</h2>
			{#if description}
				<p class="mt-1 max-w-[68ch] text-muted-foreground">
					{#if typeof description === 'string'}{description}{:else}{@render description()}{/if}
				</p>
			{/if}
		</div>
		{#if action}<div class="flex shrink-0 items-center gap-2">{@render action()}</div>{/if}
	</div>
	<div class="min-w-0">{@render children()}</div>
</section>
