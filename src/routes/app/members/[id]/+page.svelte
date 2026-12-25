<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { resolve } from '$app/paths';
	import PersonMark from '#lib/components/brand/person-mark.svelte';
	import ProjectMark from '#lib/components/brand/project-mark.svelte';
	import type { Column } from '#lib/components/data/data-table.ts';
	import DataTable from '#lib/components/data/data-table.svelte';
	import RelativeTime from '#lib/components/data/relative-time.svelte';
	import RowMenu from '#lib/components/data/row-menu.svelte';
	import ConfirmDialog from '#lib/components/form/confirm-dialog.svelte';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import Section from '#lib/components/layout/section.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import AbilityList from '#lib/features/members/ability-list.svelte';
	import AddRoleDialog from '#lib/features/members/add-role-dialog.svelte';
	import PasswordLinkDialog from '#lib/features/members/password-link-dialog.svelte';
	import { capitalize, placeName, placeValue } from '#lib/features/members/places.ts';
	import RemoveRoleDialog from '#lib/features/members/remove-role-dialog.svelte';
	import RoleSelect from '#lib/features/members/role-select.svelte';
	import { can } from '#lib/permissions.ts';
	import type { MemberBinding } from '#lib/server/members.ts';

	let { data } = $props();

	const member = $derived(data.member);
	const self = $derived(member.userId === data.user.id);
	const seesAll = $derived(can(data.bindings, 'members.write'));
	const mayRemove = $derived(
		seesAll && !self && !data.isLastOwner && member.bindings.every((b) => b.editable)
	);
	const mayLink = $derived(
		data.hasPassword && seesAll && !self && member.bindings.every((b) => b.editable)
	);
	const mayAdd = $derived(data.places.some((p) => p.roles.length > 0));

	let adding = $state(false);
	let removingMember = $state(false);
	let linking = $state(false);
	let removing = $state<MemberBinding | null>(null);

	const keepsOwner = (b: MemberBinding) =>
		data.isLastOwner && b.roleKey === 'owner' && b.scope.type === 'organization';
	const mayEdit = (b: MemberBinding) => b.editable && !keepsOwner(b);

	/** The roles the reader may choose for a binding, on its own place. */
	function choices(b: MemberBinding) {
		const place = data.places.find((p) => p.value === placeValue(b.scope));
		return data.roles.filter((r) => r.key === b.roleKey || place?.roles.includes(r.key));
	}

	const columns: Column<MemberBinding>[] = [
		{ key: 'where', label: 'Where', cell: where },
		{ key: 'role', label: 'Role', cell: role, class: 'w-64 rows:w-auto rows:col-span-2' }
	];
</script>

<svelte:head><title>{member.name} · Members · uprox</title></svelte:head>

{#snippet where(b: MemberBinding)}
	<span class="flex min-w-0 items-center gap-3 text-base font-medium break-words">
		{#if b.scope.type === 'project' && b.scopeName}
			<ProjectMark name={b.scopeName} class="size-7" />
		{/if}
		{capitalize(placeName(b.scope, b.scopeName, data.showTeams))}
	</span>
{/snippet}
{#snippet role(b: MemberBinding)}
	{#if mayEdit(b)}
		<RoleSelect {member} binding={b} roles={choices(b)} {self} showTeams={data.showTeams} />
	{:else}
		{b.roleName}
	{/if}
{/snippet}

<PageShell>
	<PageHeader title={member.name} back={{ href: resolve('/app/members'), label: 'Members' }}>
		{#snippet mark()}<PersonMark name={member.name} class="size-12 text-lg" />{/snippet}
		{#snippet meta()}
			<span class="break-all">{member.email}</span>
			<span>Joined <RelativeTime value={member.createdAt} /></span>
		{/snippet}
		{#snippet action()}
			{#if mayAdd}<Button onclick={() => (adding = true)}>Add role</Button>{/if}
			{#if mayLink || mayRemove}
				<RowMenu
					name={member.name}
					actions={[
						...(mayLink
							? [{ label: 'Create password link…', onSelect: () => (linking = true) }]
							: []),
						...(mayRemove
							? [
									{
										label: 'Remove from uprox…',
										destructive: true,
										onSelect: () => (removingMember = true)
									}
								]
							: [])
					]}
				/>
			{/if}
		{/snippet}
	</PageHeader>

	<Section
		title="Roles"
		description={member.bindings.some(keepsOwner)
			? "The last owner can't be changed. Make someone else an owner first."
			: undefined}
	>
		<DataTable
			caption="Roles of {member.name}"
			{columns}
			rows={member.bindings}
			rowKey={(b) => b.id}
			collapse="sm"
			tall
		>
			{#snippet actions(b)}
				{#if mayEdit(b)}
					<RowMenu
						name="{b.roleName} on {placeName(b.scope, b.scopeName, data.showTeams)}"
						actions={[{ label: 'Remove…', destructive: true, onSelect: () => (removing = b) }]}
					/>
				{/if}
			{/snippet}
			{#snippet empty()}
				<EmptyState
					title="No access"
					description="{member.name} has an account but no role, and can't see anything."
				/>
			{/snippet}
		</DataTable>
	</Section>

	{#if member.bindings.length}
		<Section
			title="What this adds up to"
			description={seesAll
				? undefined
				: `You only see roles in ${data.places.map((p) => (p.label.toLowerCase().startsWith('whole') ? p.label : p.label.charAt(0).toLowerCase() + p.label.slice(1))).join(', ')}. This person may have more.`}
		>
			<AbilityList bindings={member.bindings} roles={data.roles} showTeams={data.showTeams} />
		</Section>
	{/if}
</PageShell>

{#if mayAdd}
	<AddRoleDialog
		open={adding}
		onClose={() => (adding = false)}
		{member}
		roles={data.roles}
		places={data.places}
	/>
{/if}

{#if mayLink}
	<PasswordLinkDialog
		open={linking}
		onClose={() => (linking = false)}
		name={member.name}
		email={member.email}
	/>
{/if}

{#if removing}
	<RemoveRoleDialog
		bind:open={() => removing !== null, (open) => !open && (removing = null)}
		{member}
		binding={removing}
		last={seesAll && member.bindings.length === 1}
		{self}
		showTeams={data.showTeams}
	/>
{/if}

<ConfirmDialog
	bind:open={removingMember}
	title="Remove {member.name} from uprox?"
	description="The account and its roles are deleted. Tokens {member.name} created keep working."
	actionLabel="Remove member"
	action="?/remove"
	onDone={() => toast('Member removed')}
>
	{#snippet fields()}
		{#if data.activeTokens}
			<p>
				<a href={resolve('/app/tokens')} class="text-primary underline underline-offset-4">
					{data.activeTokens} active {data.activeTokens === 1 ? 'token' : 'tokens'}
				</a>
				created by {member.name}
			</p>
		{/if}
	{/snippet}
</ConfirmDialog>
