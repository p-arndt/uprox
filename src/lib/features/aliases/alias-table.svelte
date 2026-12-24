<script lang="ts">
	import type { Snippet } from 'svelte';
	import DataTable from '$lib/components/data/data-table.svelte';
	import type { Column } from '$lib/components/data/data-table';
	import RowMenu, { type RowAction } from '$lib/components/data/row-menu.svelte';

	interface Alias {
		id: string;
		name: string;
		targets: string[];
	}

	let {
		aliases,
		actionsFor,
		empty
	}: {
		/** by name */
		aliases: Alias[];
		actionsFor: (alias: Alias) => RowAction[];
		empty: Snippet;
	} = $props();

	const columns: Column<Alias>[] = $derived([
		{ key: 'name', label: 'Name', cell: name, class: 'w-1/3 rows:w-auto' },
		{ key: 'targets', label: 'Targets in order', cell: targets, class: 'rows:col-span-2' }
	]);
</script>

{#snippet name(alias: Alias)}
	<span class="font-mono font-medium break-all">{alias.name}</span>
{/snippet}
{#snippet targets(alias: Alias)}
	{#each alias.targets as target, i (target)}
		<span class="text-muted-foreground">{i > 0 ? ', then ' : ''}</span><span
			class="font-mono break-all">{target}</span
		>
	{/each}
{/snippet}

<DataTable caption="Aliases" {columns} rows={aliases} rowKey={(a) => a.id} collapse="sm" {empty}>
	{#snippet actions(alias)}<RowMenu name={alias.name} actions={actionsFor(alias)} />{/snippet}
</DataTable>
