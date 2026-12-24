<script lang="ts">
	import { page } from '$app/state';
	import AppShell from '#lib/components/shell/app-shell.svelte';
	import NavigationProgress from '#lib/features/shell/navigation-progress.svelte';
	import NoAccess from '#lib/features/shell/no-access.svelte';
	import { effectivePermissions } from '#lib/permissions.ts';

	let { data, children } = $props();

	const permissions = $derived(
		data.bindings
			.flatMap((b) => effectivePermissions(b.permissions, b.scope))
			.map((permission) => ({ permission }))
	);
</script>

<NavigationProgress />

{#if data.bindings.length === 0}
	<NoAccess email={data.user.email} />
{:else}
	<AppShell
		user={data.user}
		{permissions}
		showTeams={data.showTeams}
		organizationName={data.organizationName}
		gateway={data.gateway}
		pathname={page.url.pathname}
	>
		{@render children()}
	</AppShell>
{/if}
