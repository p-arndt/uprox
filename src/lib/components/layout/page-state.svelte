<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import type { Snippet } from 'svelte';
	import StatusMark, { type Status } from '#lib/components/data/status-mark.svelte';

	// What a page shows instead of its content when it cannot show it.
	type Kind = 'error' | 'forbidden' | 'gateway' | 'not-found';

	let {
		kind,
		title,
		description,
		children
	}: {
		kind: Kind;
		title?: string;
		description?: string;
		/** a way out: retry, or back to the list */
		children?: Snippet;
	} = $props();

	const COPY: Record<Kind, { status: Status; title: string; description: string }> = {
		error: {
			status: 'alarm',
			title: m.components_page_load_failed(),
			description: m.page_state_error_description()
		},
		forbidden: {
			status: 'off',
			title: m.page_state_forbidden_title(),
			description: m.page_state_forbidden_description()
		},
		gateway: {
			status: 'alarm',
			title: m.page_state_gateway_title(),
			description: m.page_state_gateway_description()
		},
		'not-found': {
			status: 'off',
			title: m.components_not_found(),
			description: m.page_state_not_found_description()
		}
	};
	const copy = $derived(COPY[kind]);
</script>

<div class="py-6" role={copy.status === 'alarm' ? 'alert' : undefined}>
	<h1 class="text-base font-semibold">
		<StatusMark status={copy.status} label={title ?? copy.title} />
	</h1>
	<p class="mt-1 max-w-[60ch] pl-5 text-muted-foreground">
		{description ?? copy.description}
	</p>
	{#if children}
		<div class="mt-5 flex flex-wrap items-center gap-2 pl-5">{@render children()}</div>
	{/if}
</div>
