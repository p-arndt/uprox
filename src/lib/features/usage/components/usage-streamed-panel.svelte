<script lang="ts" generics="T">
	import type { Snippet } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import SkeletonLines from '$lib/components/data/skeleton-lines.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import type { Streamed } from '$lib/features/usage/types';

	// A panel whose data arrives after the page. The rest of the page works without it.
	let {
		state: stream,
		name,
		lines = 8,
		children
	}: {
		/** undefined while it is still pending */
		state: Streamed<T> | undefined;
		/** what is missing when it fails: "Could not load {name}." */
		name: string;
		/** height of the placeholder; 0 for a panel that is usually empty */
		lines?: number;
		children: Snippet<[T]>;
	} = $props();

	let retrying = $state(false);
	async function retry() {
		retrying = true;
		await invalidateAll();
		retrying = false;
	}
</script>

{#if stream === undefined}
	{#if lines > 0}<SkeletonLines {lines} />{/if}
{:else if stream.failed}
	<div class="flex flex-wrap items-center gap-x-4 gap-y-2" role="status">
		<p>Could not load {name}.</p>
		<Button
			variant="outline"
			size="sm"
			class="border-edge"
			aria-disabled={retrying}
			onclick={() => !retrying && retry()}
		>
			{retrying ? 'Trying…' : 'Try again'}
		</Button>
	</div>
{:else}
	{@render children(stream.value)}
{/if}
