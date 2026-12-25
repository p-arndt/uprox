<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { aroundSlot, SLOT } from '#lib/i18n.ts';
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
	import { placeText, placeValue } from '#lib/features/members/places.ts';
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
	const [joinedBefore, joinedAfter] = $derived(aroundSlot(m.people_member_joined({ when: SLOT })));
	const [tokensBefore, tokensAfter] = $derived(
		aroundSlot(m.people_tokens_created_by({ tokens: SLOT, name: member.name }))
	);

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
		{ key: 'where', label: m.people_col_where(), cell: where },
		{
			key: 'role',
			label: m.people_col_role(),
			cell: role,
			class: 'w-64 rows:w-auto rows:col-span-2'
		}
	];
</script>

<svelte:head><title>{member.name} · {m.nav_members()} · uprox</title></svelte:head>

{#snippet where(b: MemberBinding)}
	<span class="flex min-w-0 items-center gap-3 text-base font-medium break-words">
		{#if b.scope.type === 'project' && b.scopeName}
			<ProjectMark name={b.scopeName} class="size-7" />
		{/if}
		{placeText(b.scope, b.scopeName, data.showTeams, 'title')}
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
	<PageHeader title={member.name} back={{ href: resolve('/app/members'), label: m.nav_members() }}>
		{#snippet mark()}<PersonMark name={member.name} class="size-12 text-lg" />{/snippet}
		{#snippet meta()}
			<span class="break-all">{member.email}</span>
			<span>{joinedBefore}<RelativeTime value={member.createdAt} />{joinedAfter}</span>
		{/snippet}
		{#snippet action()}
			{#if mayAdd}<Button onclick={() => (adding = true)}>{m.people_add_role()}</Button>{/if}
			{#if mayLink || mayRemove}
				<RowMenu
					name={member.name}
					actions={[
						...(mayLink
							? [{ label: m.people_create_password_link(), onSelect: () => (linking = true) }]
							: []),
						...(mayRemove
							? [
									{
										label: m.people_remove_from_uprox(),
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
		title={m.people_roles_section()}
		description={member.bindings.some(keepsOwner) ? m.people_roles_last_owner() : undefined}
	>
		<DataTable
			caption={m.people_roles_caption({ name: member.name })}
			{columns}
			rows={member.bindings}
			rowKey={(b) => b.id}
			collapse="sm"
			tall
		>
			{#snippet actions(b)}
				{#if mayEdit(b)}
					<RowMenu
						name={m.people_row_role_on({
							role: b.roleName,
							place: placeText(b.scope, b.scopeName, data.showTeams, 'bare')
						})}
						actions={[
							{ label: m.people_remove_action(), destructive: true, onSelect: () => (removing = b) }
						]}
					/>
				{/if}
			{/snippet}
			{#snippet empty()}
				<EmptyState
					title={m.people_no_access()}
					description={m.people_member_no_access_description({ name: member.name })}
				/>
			{/snippet}
		</DataTable>
	</Section>

	{#if member.bindings.length}
		<Section
			title={m.people_adds_up_title()}
			description={seesAll
				? undefined
				: m.people_adds_up_partial({ places: data.places.map((p) => p.phrase).join(', ') })}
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
	title={m.people_member_remove_title({ name: member.name })}
	description={m.people_member_remove_description({ name: member.name })}
	actionLabel={m.people_member_remove_action()}
	action="?/remove"
	onDone={() => toast(m.people_member_removed())}
>
	{#snippet fields()}
		{#if data.activeTokens}
			<p>
				{tokensBefore}<a
					href={resolve('/app/tokens')}
					class="text-primary underline underline-offset-4"
				>
					{m.people_active_tokens({ count: data.activeTokens })}
				</a>{tokensAfter}
			</p>
		{/if}
	{/snippet}
</ConfirmDialog>
