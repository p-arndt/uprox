<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import LinkTabs from '#lib/features/teams/link-tabs.svelte';
	import { can, effectivePermissions } from '#lib/permissions.ts';

	let { data, children } = $props();

	const general = $derived(
		can(data.bindings, 'limits.write') || can(data.bindings, 'settings.write')
	);
	const audit = $derived(
		data.bindings.some((b) =>
			effectivePermissions(b.permissions, b.scope).includes('members.write')
		)
	);
	const onAudit = $derived(page.route.id === '/app/settings/audit');
</script>

<PageShell>
	<PageHeader title={general ? 'Settings' : 'Audit log'} />
	{#if general && audit}
		<LinkTabs
			label="Settings"
			tabs={[
				{ label: 'General', href: resolve('/app/settings'), current: !onAudit },
				{ label: 'Audit log', href: resolve('/app/settings/audit'), current: onAudit }
			]}
		/>
	{/if}
	{@render children()}
</PageShell>
