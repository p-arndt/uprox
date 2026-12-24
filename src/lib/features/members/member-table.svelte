<script lang="ts">
	import { resolve } from '$app/paths';
	import PersonMark from '#lib/components/brand/person-mark.svelte';
	import ProjectMark from '#lib/components/brand/project-mark.svelte';
	import type { Column } from '#lib/components/data/data-table.ts';
	import DataTable from '#lib/components/data/data-table.svelte';
	import RelativeTime from '#lib/components/data/relative-time.svelte';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { MemberView } from '#lib/server/members.ts';
	import type { MemberFilter } from './member-list';
	import { capitalize, placeName } from './places';

	let {
		members,
		userId,
		show,
		sort,
		onSort,
		onClear
	}: {
		members: MemberView[];
		userId: string;
		show: { showTeams: boolean; showProjects: boolean };
		sort: Pick<MemberFilter, 'sort' | 'dir'>;
		onSort: (key: string) => void;
		onClear: () => void;
	} = $props();

	const MAX_LINES = 3;

	const columns: Column<MemberView>[] = [
		{ key: 'name', label: 'Name', cell: name, sortable: true },
		{ key: 'access', label: 'Access', cell: access, class: 'rows:col-span-2' },
		{ key: 'joined', label: 'Joined', cell: joined, sortable: true, class: 'w-36 rows:w-auto' }
	];
</script>

{#snippet name(m: MemberView)}
	<div class="flex min-w-0 items-center gap-3.5">
		<PersonMark name={m.name} />
		<div class="min-w-0">
			<a
				href={resolve('/app/members/[id]', { id: m.userId })}
				class="text-base font-medium break-words after:absolute after:inset-0"
			>
				{m.name}{m.userId === userId ? ' (you)' : ''}
			</a>
			<span class="block break-all text-muted-foreground">{m.email}</span>
		</div>
	</div>
{/snippet}
{#snippet access(m: MemberView)}
	{#each m.bindings.slice(0, MAX_LINES) as binding (binding.id)}
		<span class="flex min-h-6 items-center gap-2">
			<span class="shrink-0 font-medium sm:w-20">{binding.roleName}</span>
			{#if show.showTeams || show.showProjects}
				{#if binding.scope.type === 'project' && binding.scopeName}
					<ProjectMark name={binding.scopeName} class="size-5" />
				{/if}
				<span class="min-w-0 break-words text-muted-foreground">
					{capitalize(placeName(binding.scope, binding.scopeName, show.showTeams))}
				</span>
			{/if}
		</span>
	{:else}
		<span class="text-muted-foreground">No access</span>
	{/each}
	{#if m.bindings.length > MAX_LINES}
		<span class="block text-muted-foreground">+{m.bindings.length - MAX_LINES}</span>
	{/if}
{/snippet}
{#snippet joined(m: MemberView)}<RelativeTime value={m.createdAt} />{/snippet}

<DataTable
	caption="Members"
	{columns}
	rows={members}
	rowKey={(m) => m.userId}
	sort={{ key: sort.sort, dir: sort.dir }}
	{onSort}
	collapse="sm"
	tall
>
	{#snippet empty()}
		<EmptyState title="Nothing matches these filters.">
			<Button variant="outline" class="border-edge" onclick={onClear}>Clear filters</Button>
		</EmptyState>
	{/snippet}
</DataTable>
