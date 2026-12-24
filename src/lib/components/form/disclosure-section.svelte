<script lang="ts">
	import type { Snippet } from 'svelte';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';

	// The content stays mounted while closed, so its form fields are always submitted.
	let {
		title,
		summary,
		open = $bindable(false),
		children
	}: {
		title: string;
		/** what is set inside, readable while closed: "3 models, $50 a month" */
		summary?: string;
		open?: boolean;
		children: Snippet;
	} = $props();

	const id = $props.id();
</script>

<div class="border-y">
	<button
		type="button"
		class="flex min-h-11 w-full items-center gap-2 text-left"
		aria-expanded={open}
		aria-controls={id}
		onclick={() => (open = !open)}
	>
		<ChevronRight
			class="size-4 shrink-0 text-muted-foreground transition-transform duration-150 {open
				? 'rotate-90'
				: ''}"
			aria-hidden="true"
		/>
		<span class="shrink-0 font-medium">{title}</span>
		{#if summary}<span class="ml-auto truncate text-muted-foreground">{summary}</span>{/if}
	</button>
	<div {id} class="grid gap-5 pt-2 pb-5" hidden={!open}>{@render children()}</div>
</div>
