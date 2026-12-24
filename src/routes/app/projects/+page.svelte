<script lang="ts">
	import { page } from '$app/state';
	import RowMenu from '$lib/components/data/row-menu.svelte';
	import PageHeader from '$lib/components/layout/page-header.svelte';
	import PageShell from '$lib/components/layout/page-shell.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { setParams } from '$lib/features/shell/url-params';
	import ProjectDialog from '$lib/features/projects/project-dialog.svelte';
	import ProjectTable from '$lib/features/projects/project-table.svelte';
	import GroupProjectsDialog from '$lib/features/teams/group-projects-dialog.svelte';
	import { can } from '$lib/permissions';

	let { data } = $props();

	let grouping = $state(false);
	const mayCreate = $derived(data.teams.length > 0);
	const creating = $derived(mayCreate && page.url.searchParams.has('new'));
	const onlyTeam = $derived(
		!data.showTeams && can(data.bindings, 'teams.write') ? data.teams[0] : undefined
	);
</script>

<svelte:head><title>Projects · uprox</title></svelte:head>

<PageShell>
	<PageHeader title="Projects">
		{#snippet action()}
			{#if onlyTeam}
				<RowMenu
					name="projects"
					actions={[{ label: 'Group projects…', onSelect: () => (grouping = true) }]}
				/>
			{/if}
			{#if mayCreate}<Button onclick={() => setParams({ new: '1' })}>New project</Button>{/if}
		{/snippet}
	</PageHeader>
	<div>
		<ProjectTable projects={data.projects} />
		{#if data.projects.length === 1 && mayCreate && !data.showProjects}
			<p class="mt-4 text-muted-foreground">Add a project to separate apps, budgets or access.</p>
		{/if}
	</div>
</PageShell>

{#if creating}
	<ProjectDialog
		teams={data.teams}
		limitsData={data.limitsData}
		teamId={page.url.searchParams.get('team')}
		onclose={() => setParams({ new: null })}
	/>
{/if}
{#if onlyTeam}<GroupProjectsDialog bind:open={grouping} currentTeam={onlyTeam} />{/if}
