<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		title,
		description,
		meta,
		action
	}: {
		title: string;
		/** plain text, or a snippet when the copy needs inline markup (e.g. <code>) */
		description?: string | Snippet;
		/** mono fact line under the description, e.g. "8 tokens · 8 active · 0 revoked" */
		meta?: Snippet;
		/** right-aligned control (button, dialog trigger, …) */
		action?: Snippet;
	} = $props();
</script>

<div class="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
	<div class="min-w-0 flex-1 basis-56 space-y-1">
		<h1 class="font-display text-[26px] leading-tight display-type lg:text-[30px]">{title}</h1>
		{#if description}
			<p class="max-w-xl text-[13px] text-muted-foreground">
				{#if typeof description === 'string'}{description}{:else}{@render description()}{/if}
			</p>
		{/if}
		{#if meta}
			<p class="pt-1 mono-data break-words text-muted-foreground">{@render meta()}</p>
		{/if}
	</div>
	{#if action}
		<div class="flex max-w-full flex-wrap items-center gap-2">{@render action()}</div>
	{/if}
</div>
