<script lang="ts">
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { setParams } from '#lib/features/shell/url-params.ts';
	import ProjectDialog from '#lib/features/projects/project-dialog.svelte';
	import ProjectTable from '#lib/features/projects/project-table.svelte';
	import FirstTeamDialog from '#lib/features/teams/first-team-dialog.svelte';
	import { can } from '#lib/permissions.ts';

	let { data } = $props();

	let addingTeam = $state(false);
	const mayCreate = $derived(data.teams.length > 0);
	const creating = $derived(mayCreate && page.url.searchParams.has('new'));
	const onlyTeam = $derived(
		!data.showTeams && can(data.bindings, 'teams.write') ? data.teams[0] : undefined
	);
</script>

<svelte:head><title>{m.projects_title()}</title></svelte:head>

<PageShell>
	<PageHeader title={m.nav_projects()}>
		{#snippet action()}
			{#if onlyTeam}
				<Button variant="outline" class="border-edge" onclick={() => (addingTeam = true)}>
					{m.projects_add_team()}
				</Button>
			{/if}
			{#if mayCreate}<Button onclick={() => setParams({ new: '1' })}>
					{m.nav_new_project()}
				</Button>{/if}
		{/snippet}
	</PageHeader>
	<div>
		<ProjectTable projects={data.projects} />
		{#if data.projects.length === 1 && mayCreate && !data.showProjects}
			<p class="mt-4 text-muted-foreground">{m.projects_add_first_hint()}</p>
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
{#if onlyTeam}<FirstTeamDialog bind:open={addingTeam} currentTeam={onlyTeam} />{/if}
