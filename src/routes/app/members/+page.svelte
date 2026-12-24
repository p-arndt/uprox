<script lang="ts">
	import { page } from '$app/state';
	import SearchInput from '#lib/components/form/search-input.svelte';
	import SelectField from '#lib/components/form/select-field.svelte';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import Section from '#lib/components/layout/section.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import InvitationTable from '#lib/features/members/invitation-table.svelte';
	import InviteDialog from '#lib/features/members/invite-dialog.svelte';
	import {
		isFiltered,
		parseMemberFilter,
		visibleMembers
	} from '#lib/features/members/member-list.ts';
	import MemberTable from '#lib/features/members/member-table.svelte';
	import RoleLegend from '#lib/features/members/role-legend.svelte';
	import { setParams } from '#lib/features/shell/url-params.ts';

	let { data } = $props();

	const filter = $derived(parseMemberFilter(page.url.searchParams));
	const members = $derived(visibleMembers(data.members, filter));
	const show = $derived({ showTeams: data.showTeams, showProjects: data.showProjects });
	const mayInvite = $derived(data.places.some((p) => p.roles.length > 0));

	const roleOptions = $derived([
		{ value: '', label: 'Any role' },
		...data.roles.map((r) => ({ value: r.key, label: r.name })),
		{ value: 'none', label: 'Without access' }
	]);

	let typing: ReturnType<typeof setTimeout> | undefined;
	function search(q: string) {
		clearTimeout(typing);
		// browsers limit how often the address may change
		typing = setTimeout(() => setParams({ q: q.trim() }), 200);
	}
	let query = $derived(filter.q);

	const clear = () => setParams({ q: null, role: null, access: null });

	function sortBy(key: string) {
		const flip = filter.sort === key;
		const first = key === 'joined' ? 'desc' : 'asc';
		const dir = flip ? (filter.dir === 'asc' ? 'desc' : 'asc') : first;
		setParams({ sort: key, dir });
	}
</script>

<svelte:head><title>Members · uprox</title></svelte:head>

<PageShell>
	<PageHeader title="Members">
		{#snippet action()}
			{#if mayInvite}<Button onclick={() => setParams({ new: '1' })}>Invite member</Button>{/if}
		{/snippet}
	</PageHeader>

	<div>
		<div class="mb-3 flex flex-wrap items-center gap-2">
			<SearchInput
				label="Search name or email"
				bind:value={() => query, (value) => search((query = value))}
			/>
			<SelectField
				aria-label="Role"
				class="w-full sm:w-44"
				options={roleOptions}
				bind:value={
					() => (filter.withoutAccess ? 'none' : filter.role),
					(value) =>
						setParams(
							value === 'none' ? { role: null, access: 'none' } : { role: value, access: null }
						)
				}
			/>
			{#if isFiltered(filter)}
				<Button variant="ghost" onclick={clear}>Clear filters</Button>
			{/if}
			<p class="sr-only" role="status">
				{members.length} of {data.members.length} members
			</p>
		</div>
		<MemberTable
			{members}
			userId={data.user.id}
			{show}
			sort={filter}
			onSort={sortBy}
			onClear={clear}
		/>
	</div>

	{#if data.invitations.length}
		<Section title="Open invitations">
			<InvitationTable
				invitations={data.invitations}
				showWhere={data.showTeams || data.showProjects}
				showTeams={data.showTeams}
			/>
		</Section>
	{/if}

	<RoleLegend roles={data.roles} showTeams={data.showTeams} />
</PageShell>

{#if mayInvite}
	<InviteDialog
		open={page.url.searchParams.has('new')}
		onClose={() => setParams({ new: null })}
		roles={data.roles}
		places={data.places}
	/>
{/if}
