<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import PageState from '#lib/components/layout/page-state.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { abilityLabel } from '#lib/features/members/abilities.ts';
	import { NAV_ITEMS, navItemFor } from '#lib/nav.ts';

	let { status, pathname }: { status: number; pathname: string } = $props();

	const list = $derived(navItemFor(pathname, NAV_ITEMS));
	const needed = $derived(list?.anyOf?.[0]);
	const forbidden = $derived(
		needed
			? `Ask an owner or admin for the "${abilityLabel(needed)}" permission.`
			: 'Ask an owner or admin for access.'
	);
</script>

{#if status === 403}
	<PageState kind="forbidden" title="You don't have access to this page" description={forbidden}>
		<Button href={resolve('/app')} variant="outline" class="border-edge">Go to overview</Button>
	</PageState>
{:else if status === 404}
	<PageState
		kind="not-found"
		description="It may have been deleted, or you don't have access to it."
	>
		<Button href={list?.href ?? resolve('/app')} variant="outline" class="border-edge">
			Back to {list?.label.toLowerCase() ?? 'overview'}
		</Button>
	</PageState>
{:else}
	<PageState kind="error" description="Try again. If it keeps failing, check the console log.">
		<Button variant="outline" class="border-edge" onclick={() => refreshAll()}>Try again</Button>
	</PageState>
{/if}
