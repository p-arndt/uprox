<script lang="ts">
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { projectColours } from '#lib/components/brand/project-colours.ts';
	import ProjectMark from '#lib/components/brand/project-mark.svelte';
	import Count from '#lib/components/data/count.svelte';
	import DataTable from '#lib/components/data/data-table.svelte';
	import type { Column } from '#lib/components/data/data-table.ts';
	import Money from '#lib/components/data/money.svelte';
	import UsageBar from '#lib/components/data/usage-bar.svelte';
	import SearchInput from '#lib/components/form/search-input.svelte';
	import SelectField from '#lib/components/form/select-field.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { nextSort, parseSort, sortParams } from './list-url';
	import { setParams } from '#lib/features/shell/url-params.ts';
	import {
		filterProjects,
		PROJECT_SORT,
		PROJECT_SORT_KEYS,
		sortProjects,
		type ProjectRow
	} from './projects';

	let {
		projects,
		hideTeam = false
	}: {
		projects: ProjectRow[];
		/** on the page of one team */
		hideTeam?: boolean;
	} = $props();

	let q = $state(untrack(() => page.url.searchParams.get('q') ?? ''));
	let team = $state(untrack(() => page.url.searchParams.get('team') ?? ''));
	let sort = $state(
		untrack(() => parseSort(page.url.searchParams, PROJECT_SORT_KEYS, PROJECT_SORT))
	);

	const withTeam = $derived(page.data.showTeams && !hideTeam);
	const rows = $derived(sortProjects(filterProjects(projects, q, withTeam ? team : ''), sort));
	const teams = $derived(
		[...new Map(projects.map((p) => [p.teamId, p.teamName]))]
			.map(([value, label]) => ({ value, label }))
			.sort((a, b) => a.label.localeCompare(b.label))
	);
	const colours = $derived(projectColours(projects.map((p) => p.name)));
	const filtered = $derived(q.trim() !== '' || team !== '');

	function apply(change: { q?: string; team?: string }) {
		q = change.q ?? q;
		team = change.team ?? team;
		void setParams({ q: q.trim() || null, team: team || null, ...sortParams(sort, PROJECT_SORT) });
	}

	function sortBy(key: string) {
		sort = nextSort(sort, key);
		apply({});
	}

	const columns: Column<ProjectRow>[] = $derived([
		{ key: 'name', label: m.tokens_column_name(), cell: nameCell, sortable: true },
		...(withTeam
			? [
					{
						key: 'team',
						label: m.projects_column_team(),
						cell: teamCell,
						sortable: true,
						class: 'rows:hidden'
					}
				]
			: []),
		{
			key: 'tokens',
			label: m.projects_column_tokens(),
			numeric: true,
			sortable: true,
			cell: tokensCell,
			class: 'rows:hidden'
		},
		{
			key: 'requests',
			label: m.projects_column_requests(),
			numeric: true,
			sortable: true,
			cell: requestsCell
		},
		{
			key: 'spend',
			label: m.projects_column_spend(),
			numeric: true,
			sortable: true,
			cell: spendCell
		},
		{
			key: 'budget',
			label: m.projects_column_budget(),
			cell: budgetCell,
			class: 'w-44 rows:w-auto rows:col-span-2'
		}
	]);
</script>

{#snippet nameCell(p: ProjectRow)}
	<div class="flex min-w-0 items-center gap-3.5">
		<ProjectMark name={p.name} colour={colours.get(p.name)} class="size-10" />
		<div class="min-w-0">
			<a
				href={resolve('/app/projects/[id]', { id: p.id })}
				class="text-base font-medium break-words underline-offset-4 hover:underline"
			>
				{p.name}
			</a>
			{#if p.description}
				<span class="line-clamp-1 text-muted-foreground">{p.description}</span>
			{/if}
		</div>
	</div>
{/snippet}
{#snippet teamCell(p: ProjectRow)}{p.teamName}{/snippet}
{#snippet tokensCell(p: ProjectRow)}<Count value={p.activeTokens} />{/snippet}
{#snippet requestsCell(p: ProjectRow)}<Count value={p.requests} />{/snippet}
{#snippet spendCell(p: ProjectRow)}
	<span class="text-base font-medium"><Money value={p.spendUsd} digits={2} /></span>
{/snippet}
{#snippet budgetCell(p: ProjectRow)}
	{#if p.budget}
		<UsageBar
			label={m.projects_budget_of({ name: p.name })}
			used={p.budget.usedUsd}
			limit={p.budget.limitUsd}
			compact
			asShare
		/>
	{:else}
		<span class="text-muted-foreground">
			<span aria-hidden="true">—</span><span class="sr-only">{m.projects_no_budget()}</span>
		</span>
	{/if}
{/snippet}

<div>
	{#if projects.length > 1}
		<div class="mb-4 flex flex-wrap items-center gap-2" role="search">
			<SearchInput
				label={m.projects_search_label()}
				bind:value={() => q, (next) => apply({ q: next })}
			/>
			{#if withTeam && teams.length > 1}
				<SelectField
					aria-label={m.projects_team_filter()}
					value={team}
					options={[{ value: '', label: m.projects_all_teams() }, ...teams]}
					onValueChange={(next) => apply({ team: next })}
					class="w-auto max-w-52 min-w-32"
				/>
			{/if}
			{#if filtered}
				<Button variant="ghost" onclick={() => apply({ q: '', team: '' })}>
					{m.tokens_clear_filters()}
				</Button>
			{/if}
		</div>
	{/if}
	<DataTable
		caption={m.projects_caption()}
		{columns}
		{rows}
		rowKey={(p) => p.id}
		{sort}
		onSort={sortBy}
		collapse="md"
		tall
	>
		{#snippet empty()}
			<div class="flex flex-wrap items-center gap-3 border-t py-6">
				<p>{filtered ? m.tokens_nothing_matches() : m.projects_none_yet()}</p>
				{#if filtered}
					<Button
						variant="outline"
						size="sm"
						class="border-edge"
						onclick={() => apply({ q: '', team: '' })}
					>
						{m.tokens_clear_filters()}
					</Button>
				{/if}
			</div>
		{/snippet}
	</DataTable>
</div>
