<script lang="ts">
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { formatDateTime } from '#lib/format.ts';
	import Copy from '@lucide/svelte/icons/copy';
	import Ban from '@lucide/svelte/icons/ban';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import Mail from '@lucide/svelte/icons/mail';
	import type { PageData } from './$types';
	import RoleChip from './role-chip.svelte';
	import { relativeFromNow } from './member-format';

	// Pending invitations with copy-link and revoke actions.

	type Invitation = PageData['invitations'][number];

	let {
		invitations,
		inviteBaseUrl,
		canManage
	}: {
		invitations: PageData['invitations'];
		/** origin the /invite/[id] links are built on */
		inviteBaseUrl: string;
		canManage: boolean;
	} = $props();

	let revoking = $state<Invitation | null>(null);
	let revokePending = $state(false);

	async function copyInvite(id: string) {
		await navigator.clipboard.writeText(`${inviteBaseUrl}/invite/${id}`);
		toast.success('Invite link copied to clipboard');
	}
</script>

<AlertDialog.Root
	open={revoking !== null}
	onOpenChange={(open) => {
		if (!open) revoking = null;
	}}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Revoke invitation?</AlertDialog.Title>
			<AlertDialog.Description>
				The invite link for {revoking?.email} stops working. You can send a new one anytime.
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
			<form
				method="post"
				action="?/revokeInvite"
				use:enhance={() => {
					revokePending = true;
					return async ({ update }) => {
						await update();
						revokePending = false;
						revoking = null;
					};
				}}
			>
				<input type="hidden" name="invitationId" value={revoking?.id ?? ''} />
				<AlertDialog.Action type="submit" variant="destructive" disabled={revokePending}>
					{revokePending ? 'Working…' : 'Revoke invite'}
				</AlertDialog.Action>
			</form>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<section class="space-y-3">
	<div class="flex items-center gap-2">
		<Mail class="size-4 text-muted-foreground" />
		<h2 class="text-sm font-semibold tracking-tight">Pending invitations</h2>
	</div>
	<div class="data-table">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>Email</Table.Head>
					<Table.Head>Role</Table.Head>
					<Table.Head>Expires</Table.Head>
					<Table.Head class="w-12"><span class="sr-only">Actions</span></Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each invitations as inv (inv.id)}
					<Table.Row class="group">
						<Table.Cell class="font-medium">{inv.email}</Table.Cell>
						<Table.Cell>
							<RoleChip role={inv.role ?? 'member'} />
						</Table.Cell>
						<Table.Cell>
							<time
								class="mono-data text-muted-foreground"
								datetime={new Date(inv.expiresAt).toISOString()}
								title={formatDateTime(inv.expiresAt)}
							>
								{relativeFromNow(inv.expiresAt)}
							</time>
						</Table.Cell>
						<Table.Cell class="text-right">
							<DropdownMenu.Root>
								<DropdownMenu.Trigger>
									{#snippet child({ props })}
										<Button
											{...props}
											variant="ghost"
											size="icon"
											class="size-8 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100"
											aria-label={`Actions for invitation to ${inv.email}`}
										>
											<Ellipsis class="size-4" />
										</Button>
									{/snippet}
								</DropdownMenu.Trigger>
								<DropdownMenu.Content align="end">
									<DropdownMenu.Item onSelect={() => copyInvite(inv.id)}>
										<Copy />
										Copy invite link
									</DropdownMenu.Item>
									{#if canManage}
										<DropdownMenu.Item variant="destructive" onSelect={() => (revoking = inv)}>
											<Ban />
											Revoke invitation
										</DropdownMenu.Item>
									{/if}
								</DropdownMenu.Content>
							</DropdownMenu.Root>
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
</section>
