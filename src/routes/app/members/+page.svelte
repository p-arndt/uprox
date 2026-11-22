<script lang="ts">
	import { toast } from 'svelte-sonner';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import { can } from '#lib/permissions.ts';
	import Users from '@lucide/svelte/icons/users';
	import Plus from '@lucide/svelte/icons/plus';
	import { Button } from '#lib/components/ui/button/index.js';
	import InviteMemberDialog from './invite-member-dialog.svelte';
	import MembersTable from './members-table.svelte';
	import InvitationsTable from './invitations-table.svelte';
	import RoleLegend from './role-legend.svelte';

	let { data, form } = $props();
	let inviteOpen = $state(false);

	const canManage = $derived(can(data.actor, 'members:manage'));

	// Only the confirm-dialog actions report here; the invite dialog and the
	// role select handle their own results.
	$effect(() => {
		if (form?.action !== 'remove' && form?.action !== 'revokeInvite') return;
		if (!form.success) {
			toast.error(form.message ?? 'Something went wrong');
		} else if (form.action === 'remove') {
			toast.success(form.name ? `Removed ${form.name}` : 'Member removed');
		} else {
			toast.success('Invitation revoked');
		}
	});
</script>

<PageShell width="default">
	<PageHeader title="Members" description="People with access to this workspace and their roles.">
		{#snippet meta()}
			{data.members.length}
			{data.members.length === 1 ? 'member' : 'members'} · {data.invitations.length} pending {data
				.invitations.length === 1
				? 'invitation'
				: 'invitations'}
		{/snippet}
		{#snippet action()}
			{#if canManage}
				<InviteMemberDialog bind:open={inviteOpen} teams={data.teams} />
			{/if}
		{/snippet}
	</PageHeader>

	{#if data.members.length === 0}
		<EmptyState
			icon={Users}
			title="No members yet"
			description="Invite teammates to share projects, tokens and budgets with your org."
		>
			{#if canManage}
				<Button onclick={() => (inviteOpen = true)}><Plus class="size-4" /> Invite member</Button>
			{/if}
		</EmptyState>
	{:else}
		<MembersTable members={data.members} currentUserId={data.currentUserId} {canManage} />
	{/if}

	{#if data.invitations.length > 0}
		<InvitationsTable
			invitations={data.invitations}
			inviteBaseUrl={data.inviteBaseUrl}
			{canManage}
		/>
	{/if}

	<RoleLegend />
</PageShell>
