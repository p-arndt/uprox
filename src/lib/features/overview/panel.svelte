<script lang="ts" generics="T">
	import { m } from '#lib/paraglide/messages.js';
	import type { Snippet } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { Streamed } from '#lib/features/usage/types.ts';

	// A part of the page that arrives after the rest. A reload keeps what is shown and
	// dims it, so nothing blinks or jumps.
	let {
		name,
		source,
		loading,
		children
	}: {
		/** ends the sentence "Could not load …" */
		name: string;
		source: Promise<Streamed<T>>;
		/** as high as the content will be */
		loading: Snippet;
		children: Snippet<[T]>;
	} = $props();

	let result = $state.raw<Streamed<T> | null>(null);
	let busy = $state(true);

	$effect(() => {
		let active = true;
		busy = true;
		void source
			.catch(() => null)
			.then((next) => {
				if (!active) return;
				// a stream that broke off keeps what is already on screen
				result = next ?? result ?? ({ failed: true } as Streamed<T>);
				busy = false;
			});
		return () => (active = false);
	});
</script>

{#if !result}
	{@render loading()}
{:else if result.failed}
	<div role="alert" class="flex flex-wrap items-center gap-x-4 gap-y-2 py-2">
		<p>{m.overview_panel_failed({ name })}</p>
		<Button variant="outline" size="sm" class="border-edge" onclick={() => refreshAll()}>
			{m.requests_try_again()}
		</Button>
	</div>
{:else}
	<div aria-busy={busy} class="transition-opacity {busy ? 'opacity-60' : ''}">
		{@render children(result.value)}
	</div>
{/if}
