<script lang="ts">
	import { resolve } from '$app/paths';
	import type { Column } from '$lib/components/data/data-table';
	import DataTable from '$lib/components/data/data-table.svelte';
	import RelativeTime from '$lib/components/data/relative-time.svelte';
	import EmptyState from '$lib/components/layout/empty-state.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import type { MemberView } from '$lib/server/members';
	import type { MemberFilter } from './member-list';
	import { roleLine } from './places';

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
		{ key: 'access', label: 'Access', cell: access },
		{ key: 'joined', label: 'Joined', cell: joined, sortable: true, class: 'w-36 rows:w-auto' }
	];
</script>

{#snippet name(m: MemberView)}
	<span class="font-medium break-words">{m.name}{m.userId === userId ? ' (you)' : ''}</span>
	<span class="block text-xs break-all text-muted-foreground">{m.email}</span>
{/snippet}
{#snippet access(m: MemberView)}
	{#each m.bindings.slice(0, MAX_LINES) as binding (binding.id)}
		<span class="block">{roleLine(binding, show)}</span>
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
	rowHref={(m) => resolve('/app/members/[id]', { id: m.userId })}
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
