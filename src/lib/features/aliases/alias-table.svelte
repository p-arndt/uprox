<script lang="ts">
	import type { Snippet } from 'svelte';
	import ModelMark from '#lib/components/brand/model-mark.svelte';
	import DataTable from '#lib/components/data/data-table.svelte';
	import type { Column } from '#lib/components/data/data-table.ts';
	import RowMenu, { type RowAction } from '#lib/components/data/row-menu.svelte';
	import { m } from '#lib/paraglide/messages.js';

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
		{ key: 'name', label: m.aliases_col_name(), cell: name, class: 'w-1/3 rows:w-auto' },
		{
			key: 'targets',
			label: m.aliases_col_targets(),
			cell: targets,
			class: 'rows:col-span-2'
		}
	]);
</script>

{#snippet name(alias: Alias)}
	<span class="font-medium break-all">{alias.name}</span>
{/snippet}
{#snippet targets(alias: Alias)}
	<span class="flex flex-wrap items-center gap-x-2.5 gap-y-1 rows:mt-1">
		{#each alias.targets as target, i (target)}
			{#if i > 0}<span class="text-muted-foreground">{m.aliases_then()}</span>{/if}
			<span class="inline-flex max-w-full min-w-0 items-center gap-2.5">
				<ModelMark model={target} class="size-5 rounded-md" />
				<span class="min-w-0 break-all">{target}</span>
			</span>
		{/each}
	</span>
{/snippet}

<DataTable
	caption={m.aliases_table_caption()}
	{columns}
	rows={aliases}
	rowKey={(a) => a.id}
	collapse="sm"
	{empty}
>
	{#snippet actions(alias)}<RowMenu name={alias.name} actions={actionsFor(alias)} />{/snippet}
</DataTable>
