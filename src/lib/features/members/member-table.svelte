<script lang="ts">
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import PersonMark from '#lib/components/brand/person-mark.svelte';
	import ProjectMark from '#lib/components/brand/project-mark.svelte';
	import type { Column } from '#lib/components/data/data-table.ts';
	import DataTable from '#lib/components/data/data-table.svelte';
	import RelativeTime from '#lib/components/data/relative-time.svelte';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { MemberView } from '#lib/server/members.ts';
	import type { MemberFilter } from './member-list';
	import { placeText } from './places';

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
		{ key: 'name', label: m.people_col_name(), cell: name, sortable: true },
		{ key: 'access', label: m.people_col_access(), cell: access, class: 'rows:col-span-2' },
		{
			key: 'joined',
			label: m.people_col_joined(),
			cell: joined,
			sortable: true,
			class: 'w-36 rows:w-auto'
		}
	];
</script>

{#snippet name(member: MemberView)}
	<div class="flex min-w-0 items-center gap-3.5">
		<PersonMark name={member.name} />
		<div class="min-w-0">
			<a
				href={resolve('/app/members/[id]', { id: member.userId })}
				class="text-base font-medium break-words after:absolute after:inset-0"
			>
				{member.userId === userId ? m.people_name_you({ name: member.name }) : member.name}
			</a>
			<span class="block break-all text-muted-foreground">{member.email}</span>
		</div>
	</div>
{/snippet}
{#snippet access(member: MemberView)}
	{#each member.bindings.slice(0, MAX_LINES) as binding (binding.id)}
		<span class="flex min-h-6 items-center gap-2">
			<span class="shrink-0 font-medium sm:w-20">{binding.roleName}</span>
			{#if show.showTeams || show.showProjects}
				{#if binding.scope.type === 'project' && binding.scopeName}
					<ProjectMark name={binding.scopeName} class="size-5" />
				{/if}
				<span class="min-w-0 break-words text-muted-foreground">
					{placeText(binding.scope, binding.scopeName, show.showTeams, 'title')}
				</span>
			{/if}
		</span>
	{:else}
		<span class="text-muted-foreground">{m.people_no_access()}</span>
	{/each}
	{#if member.bindings.length > MAX_LINES}
		<span class="block text-muted-foreground">+{member.bindings.length - MAX_LINES}</span>
	{/if}
{/snippet}
{#snippet joined(member: MemberView)}<RelativeTime value={member.createdAt} />{/snippet}

<DataTable
	caption={m.nav_members()}
	{columns}
	rows={members}
	rowKey={(m) => m.userId}
	sort={{ key: sort.sort, dir: sort.dir }}
	{onSort}
	collapse="sm"
	tall
>
	{#snippet empty()}
		<EmptyState title={m.people_no_matches()}>
			<Button variant="outline" class="border-edge" onclick={onClear}>
				{m.people_clear_filters()}
			</Button>
		</EmptyState>
	{/snippet}
</DataTable>
