<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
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
	import { placeText } from './places';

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
			toast(m.people_invitation_link_copied({ email: invitation.email }));
		} catch {
			// plain http has no clipboard; the link is then shown for copying by hand
			sharing = invitation;
		}
	}

	const columns: Column<InvitationView>[] = $derived([
		{ key: 'email', label: m.people_col_email(), cell: address },
		{ key: 'role', label: m.people_col_role(), text: (i) => i.roleName },
		...(showWhere
			? [
					{
						key: 'where',
						label: m.people_col_where(),
						text: (i: InvitationView) => placeText(i.scope, i.scopeName, showTeams, 'title')
					}
				]
			: []),
		{ key: 'expires', label: m.people_col_expires(), cell: expires }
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
	caption={m.people_open_invitations()}
	{columns}
	rows={invitations}
	rowKey={(i) => i.id}
	collapse="sm"
	tall
>
	{#snippet actions(i)}
		<RowMenu
			name={m.people_invitation_for({ email: i.email })}
			actions={[
				{ label: m.people_copy_link(), onSelect: () => copy(i) },
				{ label: m.people_withdraw_action(), destructive: true, onSelect: () => (withdrawing = i) }
			]}
		/>
	{/snippet}
</DataTable>

<EntityDialog
	open={sharing !== null}
	onClose={() => (sharing = null)}
	title={m.people_invitation_link_title({ email: sharing?.email ?? '' })}
>
	{#if sharing}<CopyField label={m.people_invitation_link_label()} value={linkOf(sharing)} />{/if}
</EntityDialog>

<ConfirmDialog
	bind:open={() => withdrawing !== null, (open) => !open && (withdrawing = null)}
	title={m.people_withdraw_title({ email: withdrawing?.email ?? '' })}
	description={m.people_withdraw_description()}
	actionLabel={m.people_withdraw_confirm()}
	action="/app/members?/withdraw"
>
	{#snippet fields()}<input type="hidden" name="invitationId" value={withdrawing?.id} />{/snippet}
</ConfirmDialog>
