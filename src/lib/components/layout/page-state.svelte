<script lang="ts">
	import type { Snippet } from 'svelte';
	import StatusMark, { type Status } from '$lib/components/data/status-mark.svelte';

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
			title: 'This page could not be loaded',
			description: 'Nothing was changed. Try again, and check the console logs if it keeps failing.'
		},
		forbidden: {
			status: 'off',
			title: 'You do not have access to this page',
			description: 'An owner or admin can change your role under Members.'
		},
		gateway: {
			status: 'alarm',
			title: 'The gateway does not respond',
			description:
				'This page needs live data from the gateway. Check that the gateway is running and that both services share the same internal secret.'
		},
		'not-found': {
			status: 'off',
			title: 'Not found',
			description: 'It may have been deleted, or the link is wrong.'
		}
	};
	const copy = $derived(COPY[kind]);
</script>

<div class="py-6" role={copy.status === 'alarm' ? 'alert' : undefined}>
	<h1 class="text-base font-semibold">
		<StatusMark status={copy.status} label={title ?? copy.title} />
	</h1>
	<p class="mt-1 max-w-[60ch] pl-[1.125rem] text-muted-foreground">
		{description ?? copy.description}
	</p>
	{#if children}
		<div class="mt-5 flex flex-wrap items-center gap-2 pl-[1.125rem]">{@render children()}</div>
	{/if}
</div>
