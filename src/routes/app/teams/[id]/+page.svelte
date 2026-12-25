<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { aroundSlot, SLOT } from '#lib/i18n.ts';
	import { resolve } from '$app/paths';
	import TeamMark from '#lib/components/brand/team-mark.svelte';
	import RelativeTime from '#lib/components/data/relative-time.svelte';
	import RowMenu, { type RowAction } from '#lib/components/data/row-menu.svelte';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import LimitsEditor from '#lib/features/limits/limits-editor.svelte';
	import AccessList from '#lib/features/members/access-list.svelte';
	import ProjectDialog from '#lib/features/projects/project-dialog.svelte';
	import ProjectTable from '#lib/features/projects/project-table.svelte';
	import DeleteTeamDialog from '#lib/features/teams/delete-team-dialog.svelte';
	import LinkTabs from '#lib/features/teams/link-tabs.svelte';
	import RenameTeamDialog from '#lib/features/teams/rename-team-dialog.svelte';
	import TeamUsage from '#lib/features/teams/team-usage.svelte';
	import type { TeamTab } from '#lib/features/teams/team-tabs.ts';
	import { can, type Scope } from '#lib/permissions.ts';

	let { data } = $props();

	const team = $derived(data.team);
	const scope = $derived<Scope>({ type: 'team', teamId: team.id });
	const base = $derived(resolve('/app/teams/[id]', { id: team.id }));
	const [createdBefore, createdAfter] = $derived(
		aroundSlot(m.people_team_created_at({ when: SLOT }))
	);

	let creating = $state(false);
	let renaming = $state(false);
	let deleting = $state(false);

	const LABELS: Record<TeamTab, () => string> = {
		projects: m.people_team_tab_projects,
		usage: m.people_team_tab_usage,
		limits: m.people_team_tab_limits,
		access: m.people_team_tab_access
	};
	const menu = $derived<RowAction[]>([
		...(can(data.bindings, 'teams.write')
			? [{ label: m.people_rename_menu(), onSelect: () => (renaming = true) }]
			: []),
		...(data.mayDelete
			? [{ label: m.people_delete_menu(), destructive: true, onSelect: () => (deleting = true) }]
			: [])
	]);
</script>

<svelte:head>
	<title>{team.name} · {data.showTeams ? m.nav_teams() : m.nav_projects()} · uprox</title>
</svelte:head>

<PageShell>
	<PageHeader
		title={team.name}
		back={data.showTeams
			? { href: resolve('/app/teams'), label: m.nav_teams() }
			: { href: resolve('/app/projects'), label: m.nav_projects() }}
	>
		{#snippet mark()}<TeamMark projects={data.projectNames} class="size-12" />{/snippet}
		{#snippet meta()}<span>
				{createdBefore}<RelativeTime value={team.createdAt} />{createdAfter}
			</span>{/snippet}
		{#snippet action()}
			{#if data.projects?.create}
				<Button onclick={() => (creating = true)}>{m.nav_new_project()}</Button>
			{/if}
			<RowMenu name={team.name} actions={menu} />
		{/snippet}
	</PageHeader>

	{#if data.tabs.length > 1}
		<LinkTabs
			label={m.people_team_views_label({ name: team.name })}
			tabs={data.tabs.map((tab) => ({
				label: LABELS[tab](),
				href: tab === 'projects' ? base : `${base}?tab=${tab}`,
				current: tab === data.tab
			}))}
		/>
	{/if}

	{#if data.projects}
		<div class="flex flex-col gap-4">
			{#if !data.whole}
				<p class="text-muted-foreground">{m.people_partial_projects()}</p>
			{/if}
			{#if data.projects.projects.length}
				<ProjectTable projects={data.projects.projects} hideTeam />
			{:else}
				<EmptyState title={m.people_no_projects_yet()} description={m.people_projects_separate()} />
			{/if}
		</div>
		{#if creating && data.projects.create}
			<ProjectDialog
				teams={data.projects.create.teams}
				limitsData={data.projects.create.limitsData}
				teamId={team.id}
				onclose={() => (creating = false)}
			/>
		{/if}
	{:else if data.usage}
		<TeamUsage teamId={team.id} {...data.usage} />
	{:else if data.limits && team.limits}
		{#key team.id}
			<LimitsEditor
				level="team"
				name={team.name}
				limits={team.limits}
				parents={[data.limits.parent]}
				{...data.limits.editor}
				readonly={!can(data.bindings, 'limits.write', scope)}
			/>
		{/key}
	{:else if data.people}
		<AccessList {scope} {...data.people} />
	{/if}
</PageShell>

{#if menu.length}
	<RenameTeamDialog bind:open={renaming} name={team.name} />
	<DeleteTeamDialog bind:open={deleting} {team} remaining={data.remaining} />
{/if}
