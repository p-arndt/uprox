<script lang="ts">
	import type { Snippet } from 'svelte';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';

	let {
		title,
		description,
		back,
		mono = false,
		mark,
		meta,
		action
	}: {
		title: string;
		/** only when it says something the title does not */
		description?: string | Snippet;
		/** the list a detail page belongs to */
		back?: { href: string; label: string };
		/** for titles that are identifiers, such as model names */
		mono?: boolean;
		/** the sign of the thing the page is about, such as a `ProjectMark`, in size-9 */
		mark?: Snippet;
		/** a status mark and short facts, on one line under the title */
		meta?: Snippet;
		/** the page's one primary action */
		action?: Snippet;
	} = $props();
</script>

<header class="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
	<div class="min-w-0 flex-1 basis-64">
		{#if back}
			<!-- eslint-disable svelte/no-navigation-without-resolve -- callers pass resolved paths -->
			<a
				href={back.href}
				class="mb-1 -ml-1 inline-flex min-h-6 items-center gap-0.5 text-muted-foreground hover:text-foreground"
			>
				<ChevronLeft class="size-4" aria-hidden="true" />
				{back.label}
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{/if}
		<div class="flex items-center gap-3">
			{@render mark?.()}
			<h1
				class="min-w-0 text-2xl font-semibold tracking-tight text-balance break-words {mono
					? 'font-mono'
					: ''}"
			>
				{title}
			</h1>
		</div>
		{#if description}
			<p class="mt-1 max-w-[68ch] text-muted-foreground">
				{#if typeof description === 'string'}{description}{:else}{@render description()}{/if}
			</p>
		{/if}
		{#if meta}
			<div class="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-muted-foreground">
				{@render meta()}
			</div>
		{/if}
	</div>
	{#if action}<div class="flex shrink-0 flex-wrap items-center gap-2">{@render action()}</div>{/if}
</header>
