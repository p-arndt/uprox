<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import PersonMark from '#lib/components/brand/person-mark.svelte';
	import type { Column } from '#lib/components/data/data-table.ts';
	import DataTable from '#lib/components/data/data-table.svelte';
	import RowMenu from '#lib/components/data/row-menu.svelte';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import Section from '#lib/components/layout/section.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { can, type Binding, type Scope } from '#lib/permissions.ts';
	import type { InvitationView, MemberView, RoleView } from '#lib/server/members.ts';
	import { accessRows, candidates, invitationsFor, type AccessRow } from './access-rows';
	import AddPersonDialog from './add-person-dialog.svelte';
	import InvitationTable from './invitation-table.svelte';
	import { capitalize, placeName } from './places';
	import RemoveRoleDialog from './remove-role-dialog.svelte';
	import RoleSelect from './role-select.svelte';

	// The Access tab of a team or project. Posts to the actions of /app/members.
	let {
		scope,
		members,
		invitations,
		roles
	}: {
		scope: Scope;
		/** as returned by `listMembers` */
		members: MemberView[];
		/** as returned by `listInvitations`; those of other scopes are left out */
		invitations: InvitationView[];
		/** `grantableRoles` for this scope */
		roles: RoleView[];
	} = $props();

	const userId: string = $derived(page.data.user.id);
	const showTeams: boolean = $derived(page.data.showTeams);
	const bindings: Binding[] = $derived(page.data.bindings);

	const rows = $derived(accessRows(scope, members));
	const open = $derived(invitationsFor(scope, invitations));
	const mayAdd = $derived(can(bindings, 'members.write', scope) && roles.length > 0);
	// Whoever cannot read the levels above has to know that something is missing.
	const partial = $derived(!can(bindings, 'members.write'));

	let adding = $state(false);
	let removing = $state<AccessRow | null>(null);

	const from = (row: AccessRow) =>
		row.here
			? `This ${placeName(scope, null, showTeams)}`
			: capitalize(placeName(row.binding.scope, row.binding.scopeName, showTeams));

	const columns: Column<AccessRow>[] = [
		{ key: 'name', label: 'Name', cell: person },
		{ key: 'role', label: 'Role', cell: role, class: 'w-48 rows:w-auto' },
		{ key: 'from', label: 'From', text: from }
	];
</script>

{#snippet person({ member }: AccessRow)}
	<div class="flex min-w-0 items-center gap-3.5">
		<PersonMark name={member.name} />
		<div class="min-w-0">
			<a
				href={resolve('/app/members/[id]', { id: member.userId })}
				class="text-base font-medium break-words underline-offset-4 hover:underline"
			>
				{member.name}{member.userId === userId ? ' (you)' : ''}
			</a>
			<span class="block break-all text-muted-foreground">{member.email}</span>
		</div>
	</div>
{/snippet}

{#snippet role({ member, binding, here }: AccessRow)}
	{#if here && binding.editable}
		<div class="relative z-10">
			<RoleSelect {member} {binding} {roles} {showTeams} self={member.userId === userId} />
		</div>
	{:else}
		{binding.roleName}
	{/if}
{/snippet}

<div class="flex flex-col gap-10">
	<div>
		<div class="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
			<p class="max-w-[68ch] text-muted-foreground">
				{partial ? 'Roles from higher levels are not listed.' : ''}
			</p>
			{#if mayAdd}
				<Button variant="outline" class="border-edge" onclick={() => (adding = true)}>
					Add person
				</Button>
			{/if}
		</div>
		<DataTable
			caption="People with access"
			{columns}
			{rows}
			rowKey={(row) => row.binding.id}
			collapse="sm"
			tall
		>
			{#snippet actions(row)}
				{#if row.here && row.binding.editable}
					<RowMenu
						name={row.member.name}
						actions={[
							{ label: 'Remove role…', destructive: true, onSelect: () => (removing = row) }
						]}
					/>
				{/if}
			{/snippet}
			{#snippet empty()}
				<EmptyState
					title="Nobody has a role here"
					description="People with a role on this {placeName(scope, null, showTeams)} appear here."
				/>
			{/snippet}
		</DataTable>
	</div>

	{#if open.length}
		<Section title="Open invitations">
			<InvitationTable invitations={open} showWhere={false} {showTeams} />
		</Section>
	{/if}
</div>

{#if mayAdd}
	<AddPersonDialog
		open={adding}
		onClose={() => (adding = false)}
		{scope}
		people={candidates(scope, members)}
		{roles}
	/>
{/if}

{#if removing}
	<RemoveRoleDialog
		bind:open={() => removing !== null, (value) => !value && (removing = null)}
		member={removing.member}
		binding={removing.binding}
		last={can(bindings, 'members.write') && removing.member.bindings.length === 1}
		self={removing.member.userId === userId}
		{showTeams}
	/>
{/if}
