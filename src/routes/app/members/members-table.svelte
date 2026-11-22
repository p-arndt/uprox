<script lang="ts">
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { formatDateTime } from '#lib/format.ts';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import type { PageData } from './$types';
	import { isEscalation, roleLabel, roleOptions } from './member-roles';
	import RoleChip from './role-chip.svelte';
	import { initials, relativeFromNow } from './member-format';

	// Workspace members with inline role changes and removal.

	type Member = PageData['members'][number];

	let {
		members,
		currentUserId,
		canManage
	}: {
		members: Member[];
		currentUserId: string;
		canManage: boolean;
	} = $props();

	// One hidden form carries every role change; the selects only decide what
	// goes into it. `pending` holds the in-flight change so the row shows the
	// new role while saving and falls back to the stored one if it fails.
	let roleForm: HTMLFormElement | undefined = $state();
	let pending = $state<{ memberId: string; role: string } | null>(null);
	let confirm = $state<{ member: Member; role: string } | null>(null);
	let removing = $state<Member | null>(null);
	let removePending = $state(false);

	function submitRole(memberId: string, role: string) {
		if (!roleForm) return;
		(roleForm.elements.namedItem('memberId') as HTMLInputElement).value = memberId;
		(roleForm.elements.namedItem('role') as HTMLInputElement).value = role;
		pending = { memberId, role };
		roleForm.requestSubmit();
	}

	function requestRole(member: Member, role: string) {
		if (role === member.role || pending) return;
		if (isEscalation(member.role, role)) confirm = { member, role };
		else submitRole(member.id, role);
	}

	function confirmRole() {
		if (!confirm) return;
		submitRole(confirm.member.id, confirm.role);
		confirm = null;
	}
</script>

<form
	method="post"
	action="?/changeRole"
	class="hidden"
	bind:this={roleForm}
	use:enhance={() =>
		async ({ result, update }) => {
			const role = pending?.role ?? '';
			if (result.type === 'error') {
				pending = null;
				toast.error(result.error?.message ?? 'Could not change the role');
				return;
			}
			await update({ reset: false });
			pending = null;
			if (result.type === 'success') toast.success(`Role updated to ${roleLabel(role)}`);
			else if (result.type === 'failure') {
				toast.error((result.data?.message as string | undefined) ?? 'Could not change the role');
			}
		}}
>
	<input type="hidden" name="memberId" />
	<input type="hidden" name="role" />
</form>

<AlertDialog.Root
	open={confirm !== null}
	onOpenChange={(open) => {
		if (!open) confirm = null;
	}}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>
				Make {confirm?.member.name}
				{confirm?.role === 'admin' ? 'an admin' : 'the owner'}?
			</AlertDialog.Title>
			<AlertDialog.Description>
				They get full access: providers, templates, projects, tokens, model prices, settings and
				members, including removing other admins.
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
			<AlertDialog.Action onclick={confirmRole}>
				Make {confirm ? roleLabel(confirm.role).toLowerCase() : ''}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<AlertDialog.Root
	open={removing !== null}
	onOpenChange={(open) => {
		if (!open) removing = null;
	}}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Remove {removing?.name}?</AlertDialog.Title>
			<AlertDialog.Description>
				They immediately lose access to this workspace. You can re-invite them later.
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
			<form
				method="post"
				action="?/remove"
				use:enhance={() => {
					removePending = true;
					return async ({ update }) => {
						await update();
						removePending = false;
						removing = null;
					};
				}}
			>
				<input type="hidden" name="memberIdOrEmail" value={removing?.id ?? ''} />
				<AlertDialog.Action type="submit" variant="destructive" disabled={removePending}>
					{removePending ? 'Working…' : 'Remove member'}
				</AlertDialog.Action>
			</form>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<div class="data-table">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head>Member</Table.Head>
				<Table.Head>Role</Table.Head>
				<Table.Head>Teams</Table.Head>
				<Table.Head>Joined</Table.Head>
				<Table.Head class="w-12"><span class="sr-only">Actions</span></Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each members as m (m.id)}
				{@const isSelf = m.userId === currentUserId}
				{@const editable = canManage && !isSelf && m.role !== 'owner'}
				{@const shownRole = pending?.memberId === m.id ? pending.role : m.role}
				<Table.Row class="group">
					<Table.Cell>
						<div class="flex min-w-0 items-center gap-3">
							<span
								aria-hidden="true"
								class="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[10px] font-semibold text-brand-ink"
							>
								{initials(m.name)}
							</span>
							<div class="min-w-0">
								<div class="truncate font-medium">
									{m.name}
									{#if isSelf}<span class="text-xs text-muted-foreground">(you)</span>{/if}
								</div>
								<div class="truncate text-xs text-muted-foreground">{m.email}</div>
							</div>
						</div>
					</Table.Cell>
					<Table.Cell>
						{#if editable}
							<!-- The getter always reads the stored role, so a cancelled
							     confirmation or a failed save snaps the select back. -->
							<Select.Root
								type="single"
								bind:value={() => shownRole, (v) => requestRole(m, v)}
								disabled={pending !== null}
							>
								<Select.Trigger class="h-8 w-28" aria-label={`Role of ${m.name}`}>
									{roleLabel(shownRole)}
								</Select.Trigger>
								<Select.Content>
									{#each roleOptions as o (o.value)}
										<Select.Item value={o.value} label={o.label}>{o.label}</Select.Item>
									{/each}
								</Select.Content>
							</Select.Root>
						{:else}
							<RoleChip role={m.role} />
						{/if}
					</Table.Cell>
					<Table.Cell>
						{#if m.teams.length === 0}
							<span class="text-muted-foreground">—</span>
						{:else}
							<ul class="flex flex-wrap gap-1.5">
								{#each m.teams as t (t.teamId)}
									<li
										class="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium"
										title={t.role === 'admin' ? 'Team admin' : 'Team member'}
									>
										{t.teamName}
										{#if t.role === 'admin'}
											<span class="text-muted-foreground">admin</span>
										{/if}
									</li>
								{/each}
							</ul>
						{/if}
					</Table.Cell>
					<Table.Cell>
						<time
							class="mono-data text-muted-foreground"
							datetime={new Date(m.createdAt).toISOString()}
							title={formatDateTime(m.createdAt)}
						>
							{relativeFromNow(m.createdAt)}
						</time>
					</Table.Cell>
					<Table.Cell class="text-right">
						{#if editable}
							<DropdownMenu.Root>
								<DropdownMenu.Trigger>
									{#snippet child({ props })}
										<Button
											{...props}
											variant="ghost"
											size="icon"
											class="size-8 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100"
											aria-label={`Actions for ${m.name}`}
										>
											<Ellipsis class="size-4" />
										</Button>
									{/snippet}
								</DropdownMenu.Trigger>
								<DropdownMenu.Content align="end">
									<DropdownMenu.Item variant="destructive" onSelect={() => (removing = m)}>
										<Trash2 />
										Remove member
									</DropdownMenu.Item>
								</DropdownMenu.Content>
							</DropdownMenu.Root>
						{/if}
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>
