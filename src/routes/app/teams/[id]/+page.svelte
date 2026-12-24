<script lang="ts">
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

	let creating = $state(false);
	let renaming = $state(false);
	let deleting = $state(false);

	const LABELS: Record<TeamTab, string> = {
		projects: 'Projects',
		usage: 'Usage',
		limits: 'Limits',
		access: 'Access'
	};
	const menu = $derived<RowAction[]>([
		...(can(data.bindings, 'teams.write')
			? [{ label: 'Rename…', onSelect: () => (renaming = true) }]
			: []),
		...(data.mayDelete
			? [{ label: 'Delete…', destructive: true, onSelect: () => (deleting = true) }]
			: [])
	]);
</script>

<svelte:head>
	<title>{team.name} · {data.showTeams ? 'Teams' : 'Projects'} · uprox</title>
</svelte:head>

<PageShell>
	<PageHeader
		title={team.name}
		back={data.showTeams
			? { href: resolve('/app/teams'), label: 'Teams' }
			: { href: resolve('/app/projects'), label: 'Projects' }}
	>
		{#snippet mark()}<TeamMark projects={data.projectNames} class="size-12" />{/snippet}
		{#snippet meta()}<span>Created <RelativeTime value={team.createdAt} /></span>{/snippet}
		{#snippet action()}
			{#if data.projects?.create}
				<Button onclick={() => (creating = true)}>New project</Button>
			{/if}
			<RowMenu name={team.name} actions={menu} />
		{/snippet}
	</PageHeader>

	{#if data.tabs.length > 1}
		<LinkTabs
			label="Views of {team.name}"
			tabs={data.tabs.map((tab) => ({
				label: LABELS[tab],
				href: tab === 'projects' ? base : `${base}?tab=${tab}`,
				current: tab === data.tab
			}))}
		/>
	{/if}

	{#if data.projects}
		<div class="flex flex-col gap-4">
			{#if !data.whole}
				<p class="text-muted-foreground">You see the projects you have access to.</p>
			{/if}
			{#if data.projects.projects.length}
				<ProjectTable projects={data.projects.projects} hideTeam />
			{:else}
				<EmptyState
					title="No projects yet"
					description="Projects separate apps, budgets and access."
				/>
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
