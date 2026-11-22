<script lang="ts">
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { initials } from '../../members/member-format';
	import { teamRoleLabel } from '../team-display';

	// Team members with their team role. The menu changes the role or removes the
	// person; both go through the team's own actions, never the org member list.

	export interface TeamMemberRow {
		userId: string;
		name: string;
		email: string;
		role: 'admin' | 'member';
	}

	let { members, canManage }: { members: TeamMemberRow[]; canManage: boolean } = $props();

	let roleForm: HTMLFormElement | undefined = $state();
	let pending = $state<string | null>(null);
	let removing = $state<TeamMemberRow | null>(null);
	let removePending = $state(false);

	function submitRole(member: TeamMemberRow, role: 'admin' | 'member') {
		if (!roleForm) return;
		(roleForm.elements.namedItem('userId') as HTMLInputElement).value = member.userId;
		(roleForm.elements.namedItem('role') as HTMLInputElement).value = role;
		pending = member.userId;
		roleForm.requestSubmit();
	}
</script>

<!-- One hidden form carries every role change; the menu only decides what goes into it. -->
<form
	method="post"
	action="?/setRole"
	class="hidden"
	bind:this={roleForm}
	use:enhance={() =>
		async ({ result, update }) => {
			pending = null;
			if (result.type === 'failure') {
				toast.error((result.data?.message as string | undefined) ?? 'Could not change the role');
				return;
			}
			await update({ reset: false });
		}}
>
	<input type="hidden" name="userId" />
	<input type="hidden" name="role" />
</form>

<AlertDialog.Root
	open={removing !== null}
	onOpenChange={(open) => {
		if (!open) removing = null;
	}}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Remove {removing?.name} from this team?</AlertDialog.Title>
			<AlertDialog.Description>
				They lose access to the team's projects and limits. Their account stays, and they can be
				added back.
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
			<form
				method="post"
				action="?/removeMember"
				use:enhance={() => {
					removePending = true;
					return async ({ update }) => {
						await update();
						removePending = false;
						removing = null;
						toast.success('Member removed from the team');
					};
				}}
			>
				<input type="hidden" name="userId" value={removing?.userId ?? ''} />
				<AlertDialog.Action type="submit" variant="destructive" disabled={removePending}>
					{removePending ? 'Working…' : 'Remove from team'}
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
				<Table.Head>Team role</Table.Head>
				<Table.Head class="w-12"><span class="sr-only">Actions</span></Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each members as m (m.userId)}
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
								<div class="truncate font-medium">{m.name}</div>
								<div class="truncate text-xs text-muted-foreground">{m.email}</div>
							</div>
						</div>
					</Table.Cell>
					<Table.Cell>
						<span
							class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium {m.role ===
							'admin'
								? 'bg-brand-soft text-brand-ink'
								: 'border text-muted-foreground'}"
						>
							{#if m.role === 'admin'}<ShieldCheck class="size-3" />{/if}
							{teamRoleLabel(m.role)}
						</span>
					</Table.Cell>
					<Table.Cell class="text-right">
						{#if canManage}
							<DropdownMenu.Root>
								<DropdownMenu.Trigger>
									{#snippet child({ props })}
										<Button
											{...props}
											variant="ghost"
											size="icon"
											class="size-8 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100"
											aria-label={`Actions for ${m.name}`}
											disabled={pending === m.userId}
										>
											<Ellipsis class="size-4" />
										</Button>
									{/snippet}
								</DropdownMenu.Trigger>
								<DropdownMenu.Content align="end" class="min-w-44">
									<DropdownMenu.Item
										onSelect={() => submitRole(m, m.role === 'admin' ? 'member' : 'admin')}
									>
										{m.role === 'admin' ? 'Make member' : 'Make team admin'}
									</DropdownMenu.Item>
									<DropdownMenu.Separator />
									<DropdownMenu.Item variant="destructive" onSelect={() => (removing = m)}>
										<Trash2 /> Remove from team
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
