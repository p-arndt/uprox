<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import Check from '@lucide/svelte/icons/check';
	import Minus from '@lucide/svelte/icons/minus';
	import type { MemberBinding, RoleView } from '#lib/server/members.ts';
	import { abilityRows, type AbilityRow } from './abilities';
	import { placeText } from './places';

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
				where: placeText(b.scope, b.scopeName, showTeams, 'title')
			})),
			showTeams
		)
	);

	/** Most abilities come from the same role on the same place, which is then said once. */
	const groups = $derived.by(() => {
		const found: { key: string; first: AbilityRow; rows: AbilityRow[] }[] = [];
		for (const row of rows) {
			const key = JSON.stringify([row.where, row.through]);
			const group = found.find((g) => g.key === key);
			if (group) group.rows.push(row);
			else found.push({ key, first: row, rows: [row] });
		}
		return found.sort((a, b) => Number(a.first.where === null) - Number(b.first.where === null));
	});
</script>

<div class="grid gap-8">
	{#each groups as { key, first, rows: abilities } (key)}
		<div>
			<h3 class="text-base font-medium break-words">
				{first.where ?? m.people_not_allowed()}
				{#if first.where}
					<span class="font-normal text-muted-foreground">
						{m.people_through({ roles: first.through.join(', ') })}
					</span>
				{/if}
			</h3>
			<ul class="mt-3 grid gap-x-8 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
				{#each abilities as ability (ability.permission)}
					<li class="flex items-center gap-2.5 {first.where ? '' : 'text-muted-foreground'}">
						{#if first.where}
							<Check class="size-4 shrink-0 text-primary" aria-hidden="true" />
						{:else}
							<Minus class="size-4 shrink-0" aria-hidden="true" />
						{/if}
						{ability.label()}
					</li>
				{/each}
			</ul>
		</div>
	{/each}
</div>
