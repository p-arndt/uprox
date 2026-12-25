<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import PageState from '#lib/components/layout/page-state.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { abilityLabel } from '#lib/features/members/abilities.ts';
	import { navItemFor, navItems } from '#lib/nav.ts';

	let { status, pathname }: { status: number; pathname: string } = $props();

	const list = $derived(navItemFor(pathname, navItems()));
	const needed = $derived(list?.anyOf?.[0]);
	// Keyed by href: each label is written out whole, not lower-cased from the nav text.
	const BACK_TO: Record<string, () => string> = {
		'/app': m.components_back_to_overview,
		'/app/requests': m.error_view_back_to_requests,
		'/app/usage': m.error_view_back_to_usage,
		'/app/projects': m.error_view_back_to_projects,
		'/app/tokens': m.error_view_back_to_tokens,
		'/app/models': m.error_view_back_to_models,
		'/app/connections': m.error_view_back_to_connections,
		'/app/teams': m.error_view_back_to_teams,
		'/app/members': m.error_view_back_to_members,
		'/app/settings': m.error_view_back_to_settings
	};
	const backLabel = $derived((list && BACK_TO[list.href]?.()) || m.components_back_to_overview());
	const forbidden = $derived(
		needed
			? m.error_view_forbidden_permission({ permission: abilityLabel(needed) })
			: m.error_view_forbidden_access()
	);
</script>

{#if status === 403}
	<PageState kind="forbidden" title={m.error_view_forbidden_title()} description={forbidden}>
		<Button href={resolve('/app')} variant="outline" class="border-edge">
			{m.components_go_to_overview()}
		</Button>
	</PageState>
{:else if status === 404}
	<PageState kind="not-found" description={m.error_view_not_found_description()}>
		<Button href={list?.href ?? resolve('/app')} variant="outline" class="border-edge">
			{backLabel}
		</Button>
	</PageState>
{:else}
	<PageState kind="error" description={m.components_retry_hint()}>
		<Button variant="outline" class="border-edge" onclick={() => refreshAll()}>
			{m.components_try_again()}
		</Button>
	</PageState>
{/if}
