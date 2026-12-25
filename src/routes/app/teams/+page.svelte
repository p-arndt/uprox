<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { resolve } from '$app/paths';
	import type { Column } from '#lib/components/data/data-table.ts';
	import DataTable from '#lib/components/data/data-table.svelte';
	import { projectColours, projectFill } from '#lib/components/brand/project-colours.ts';
	import TeamMark from '#lib/components/brand/team-mark.svelte';
	import Count from '#lib/components/data/count.svelte';
	import Money from '#lib/components/data/money.svelte';
	import UsageBar from '#lib/components/data/usage-bar.svelte';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { setParams } from '#lib/features/shell/url-params.ts';
	import NewTeamDialog from '#lib/features/teams/new-team-dialog.svelte';
	import {
		DEFAULT_TEAM_SORT,
		firstDir,
		sortTeams,
		type TeamRow
	} from '#lib/features/teams/team-list.ts';
	import { can } from '#lib/permissions.ts';

	let { data } = $props();

	let creating = $state(false);
	const mayCreate = $derived(can(data.bindings, 'teams.write'));
	const rows = $derived(sortTeams(data.teams, data.sort));
	const colours = $derived(
		projectColours(data.teams.flatMap((t) => t.split.map((project) => project.name)))
	);
	const highest = $derived(Math.max(...data.teams.map((t) => t.spend ?? 0)) || 1);

	function sortBy(key: string) {
		const { sort } = data;
		const dir = sort.key === key ? (sort.dir === 'asc' ? 'desc' : 'asc') : firstDir(key);
		const isDefault = key === DEFAULT_TEAM_SORT.key && dir === DEFAULT_TEAM_SORT.dir;
		setParams(isDefault ? { sort: null, dir: null } : { sort: key, dir });
	}

	const columns: Column<TeamRow>[] = $derived([
		{ key: 'name', label: m.people_col_name(), cell: name, sortable: true },
		{
			key: 'projects',
			label: m.people_col_projects(),
			cell: projects,
			numeric: true,
			sortable: true
		},
		{
			key: 'requests',
			label: m.people_col_requests_month(),
			cell: requests,
			numeric: true,
			sortable: true
		},
		{ key: 'spend', label: m.people_col_spend_month(), cell: spend, numeric: true, sortable: true },
		{
			key: 'budget',
			label: m.people_col_budget_month(),
			cell: budget,
			sortable: true,
			class: 'w-52 rows:w-auto'
		}
	]);
</script>

<svelte:head><title>{m.nav_teams()} · uprox</title></svelte:head>

{#snippet name(t: TeamRow)}
	<div class="flex min-w-0 items-center gap-3.5">
		<TeamMark projects={t.split.map((project) => project.name)} {colours} />
		<div class="min-w-0">
			<a
				href={resolve('/app/teams/[id]', { id: t.id })}
				class="text-base font-medium break-words after:absolute after:inset-0"
			>
				{t.name}
			</a>
			<span class="line-clamp-1 text-muted-foreground">
				{t.split.map((project) => project.name).join(', ') || m.people_no_projects_yet()}
			</span>
		</div>
	</div>
{/snippet}
{#snippet projects(t: TeamRow)}<Count value={t.projects} />{/snippet}
{#snippet requests(t: TeamRow)}<Count value={t.requests} />{/snippet}
{#snippet spend(t: TeamRow)}
	<span class="text-base font-medium"><Money value={t.spend} digits={2} /></span>
	{#if t.spend}
		<!-- As long as the team's spend is beside the others, cut by its projects. -->
		<span class="mt-1 ml-auto flex h-1.5 w-40 justify-end gap-0.5 rows:hidden" aria-hidden="true">
			{#each t.split as project (project.name)}
				{#if project.spend}
					<span
						class="h-full rounded-full"
						style:width="{(project.spend / highest) * 100}%"
						style:background={projectFill(colours.get(project.name)!)}
					></span>
				{/if}
			{/each}
		</span>
	{/if}
{/snippet}
{#snippet budget(t: TeamRow)}
	{#if t.budget}
		<UsageBar
			label={m.people_team_budget_label({ name: t.name })}
			used={t.budget.spent}
			limit={t.budget.limit}
			compact
			asShare
		/>
	{:else}
		<Money value={null} />
	{/if}
{/snippet}

<PageShell>
	<PageHeader title={m.nav_teams()}>
		{#snippet action()}
			{#if mayCreate}<Button onclick={() => (creating = true)}>{m.people_new_team()}</Button>{/if}
		{/snippet}
	</PageHeader>
	<DataTable
		caption={m.nav_teams()}
		{columns}
		{rows}
		rowKey={(t) => t.id}
		tall
		sort={data.sort}
		onSort={sortBy}
	/>
</PageShell>

{#if mayCreate}<NewTeamDialog bind:open={creating} limits={data.newTeamLimits} />{/if}
