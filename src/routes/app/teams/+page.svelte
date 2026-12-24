<script lang="ts">
	import { resolve } from '$app/paths';
	import type { Column } from '$lib/components/data/data-table';
	import DataTable from '$lib/components/data/data-table.svelte';
	import Count from '$lib/components/data/count.svelte';
	import Money from '$lib/components/data/money.svelte';
	import UsageBar from '$lib/components/data/usage-bar.svelte';
	import PageHeader from '$lib/components/layout/page-header.svelte';
	import PageShell from '$lib/components/layout/page-shell.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { setParams } from '$lib/features/shell/url-params';
	import NewTeamDialog from '$lib/features/teams/new-team-dialog.svelte';
	import {
		DEFAULT_TEAM_SORT,
		firstDir,
		sortTeams,
		type TeamRow
	} from '$lib/features/teams/team-list';
	import { can } from '$lib/permissions';

	let { data } = $props();

	let creating = $state(false);
	const mayCreate = $derived(can(data.bindings, 'teams.write'));
	const rows = $derived(sortTeams(data.teams, data.sort));

	function sortBy(key: string) {
		const { sort } = data;
		const dir = sort.key === key ? (sort.dir === 'asc' ? 'desc' : 'asc') : firstDir(key);
		const isDefault = key === DEFAULT_TEAM_SORT.key && dir === DEFAULT_TEAM_SORT.dir;
		setParams(isDefault ? { sort: null, dir: null } : { sort: key, dir });
	}

	const columns: Column<TeamRow>[] = $derived([
		{ key: 'name', label: 'Name', cell: name, sortable: true },
		{ key: 'projects', label: 'Projects', cell: projects, numeric: true, sortable: true },
		{
			key: 'requests',
			label: 'Requests this month',
			cell: requests,
			numeric: true,
			sortable: true
		},
		{ key: 'spend', label: 'Spend this month', cell: spend, numeric: true, sortable: true },
		{
			key: 'budget',
			label: 'Monthly budget',
			cell: budget,
			sortable: true,
			class: 'w-52 rows:w-auto'
		}
	]);
</script>

<svelte:head><title>Teams · uprox</title></svelte:head>

{#snippet name(t: TeamRow)}<span class="font-medium break-words">{t.name}</span>{/snippet}
{#snippet projects(t: TeamRow)}<Count value={t.projects} />{/snippet}
{#snippet requests(t: TeamRow)}<Count value={t.requests} />{/snippet}
{#snippet spend(t: TeamRow)}<Money value={t.spend} digits={2} />{/snippet}
{#snippet budget(t: TeamRow)}
	{#if t.budget}
		<UsageBar
			label="Monthly budget of {t.name}"
			used={t.budget.spent}
			limit={t.budget.limit}
			compact
		/>
	{:else}
		<Money value={null} />
	{/if}
{/snippet}

<PageShell>
	<PageHeader title="Teams">
		{#snippet action()}
			{#if mayCreate}<Button onclick={() => (creating = true)}>New team</Button>{/if}
		{/snippet}
	</PageHeader>
	<DataTable
		caption="Teams"
		{columns}
		{rows}
		rowKey={(t) => t.id}
		rowHref={(t) => resolve('/app/teams/[id]', { id: t.id })}
		sort={data.sort}
		onSort={sortBy}
	/>
</PageShell>

{#if mayCreate}<NewTeamDialog bind:open={creating} limits={data.newTeamLimits} />{/if}
