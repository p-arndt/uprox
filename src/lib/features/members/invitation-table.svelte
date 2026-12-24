<script lang="ts">
	import Mail from '@lucide/svelte/icons/mail';
	import { toast } from 'svelte-sonner';
	import CopyField from '#lib/components/data/copy-field.svelte';
	import type { Column } from '#lib/components/data/data-table.ts';
	import DataTable from '#lib/components/data/data-table.svelte';
	import RelativeTime from '#lib/components/data/relative-time.svelte';
	import RowMenu from '#lib/components/data/row-menu.svelte';
	import ConfirmDialog from '#lib/components/form/confirm-dialog.svelte';
	import EntityDialog from '#lib/components/form/entity-dialog.svelte';
	import type { InvitationView } from '#lib/server/members.ts';
	import { capitalize, placeName } from './places';

	let {
		invitations,
		showWhere,
		showTeams
	}: { invitations: InvitationView[]; showWhere: boolean; showTeams: boolean } = $props();

	let sharing = $state<InvitationView | null>(null);
	let withdrawing = $state<InvitationView | null>(null);

	const linkOf = (i: InvitationView) => `${location.origin}/invite/${i.id}`;

	async function copy(invitation: InvitationView) {
		try {
			await navigator.clipboard.writeText(linkOf(invitation));
			toast(`Invitation link for ${invitation.email} copied`);
		} catch {
			// plain http has no clipboard; the link is then shown for copying by hand
			sharing = invitation;
		}
	}

	const columns: Column<InvitationView>[] = $derived([
		{ key: 'email', label: 'Email', cell: address },
		{ key: 'role', label: 'Role', text: (i) => i.roleName },
		...(showWhere
			? [
					{
						key: 'where',
						label: 'Where',
						text: (i: InvitationView) => capitalize(placeName(i.scope, i.scopeName, showTeams))
					}
				]
			: []),
		{ key: 'expires', label: 'Expires', cell: expires }
	]);
</script>

{#snippet address(i: InvitationView)}
	<div class="flex min-w-0 items-center gap-3.5">
		<span
			class="grid size-10 shrink-0 place-items-center rounded-full border border-dashed border-edge text-muted-foreground"
			aria-hidden="true"
		>
			<Mail class="size-4" />
		</span>
		<span class="text-base font-medium break-all">{i.email}</span>
	</div>
{/snippet}
{#snippet expires(i: InvitationView)}<RelativeTime value={i.expiresAt} />{/snippet}

<DataTable
	caption="Open invitations"
	{columns}
	rows={invitations}
	rowKey={(i) => i.id}
	collapse="sm"
	tall
>
	{#snippet actions(i)}
		<RowMenu
			name="the invitation for {i.email}"
			actions={[
				{ label: 'Copy link', onSelect: () => copy(i) },
				{ label: 'Withdraw…', destructive: true, onSelect: () => (withdrawing = i) }
			]}
		/>
	{/snippet}
</DataTable>

<EntityDialog
	open={sharing !== null}
	onClose={() => (sharing = null)}
	title="Invitation link for {sharing?.email}"
>
	{#if sharing}<CopyField label="Invitation link" value={linkOf(sharing)} />{/if}
</EntityDialog>

<ConfirmDialog
	bind:open={() => withdrawing !== null, (open) => !open && (withdrawing = null)}
	title="Withdraw the invitation for {withdrawing?.email}?"
	description="The link stops working."
	actionLabel="Withdraw invitation"
	action="/app/members?/withdraw"
>
	{#snippet fields()}<input type="hidden" name="invitationId" value={withdrawing?.id} />{/snippet}
</ConfirmDialog>
