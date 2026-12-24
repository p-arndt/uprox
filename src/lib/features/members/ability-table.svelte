<script lang="ts">
	import type { Column } from '$lib/components/data/data-table';
	import DataTable from '$lib/components/data/data-table.svelte';
	import type { MemberBinding, RoleView } from '$lib/server/members';
	import { abilityRows, type AbilityRow } from './abilities';
	import { placeName } from './places';

	let {
		bindings,
		roles,
		showTeams
	}: { bindings: MemberBinding[]; roles: RoleView[]; showTeams: boolean } = $props();

	const rows = $derived(
		abilityRows(
			bindings.map((b) => ({
				role: b.roleKey,
				roleName: b.roleName,
				permissions: roles.find((r) => r.key === b.roleKey)?.permissions ?? [],
				scope: b.scope,
				where: placeName(b.scope, b.scopeName, showTeams)
			})),
			showTeams
		)
	);

	const columns: Column<AbilityRow>[] = [
		{ key: 'ability', label: 'Ability', cell: ability },
		// stacked, both columns become one short line without labels
		{
			key: 'where',
			label: 'Where',
			cell: where,
			class: 'rows:col-span-2 rows:before:hidden! rows:-mt-1.5'
		},
		{ key: 'through', label: 'Through', cell: through, class: 'w-48 rows:hidden' }
	];
</script>

{#snippet ability(row: AbilityRow)}
	<span class={row.where ? '' : 'text-muted-foreground'}>{row.label}</span>
{/snippet}
{#snippet where(row: AbilityRow)}
	<span class={row.where ? 'break-words' : 'text-muted-foreground'}>{row.where ?? 'No'}</span>
	{#if row.where}
		<span class="hidden text-muted-foreground rows:inline">through {row.through.join(', ')}</span>
	{/if}
{/snippet}
{#snippet through(row: AbilityRow)}
	<span class="text-muted-foreground">{row.through.join(', ')}</span>
{/snippet}

<DataTable caption="Abilities" {columns} {rows} rowKey={(row) => row.permission} collapse="sm" />
