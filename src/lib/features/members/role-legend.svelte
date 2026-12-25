<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import Check from '@lucide/svelte/icons/check';
	import DisclosureSection from '#lib/components/form/disclosure-section.svelte';
	import type { RoleView } from '#lib/server/members.ts';
	import { visibleAbilities } from './abilities';

	let { roles, showTeams }: { roles: RoleView[]; showTeams: boolean } = $props();

	// weakest first, so the checks grow into a staircase
	const columns = $derived([...roles].sort((a, b) => a.permissions.length - b.permissions.length));
</script>

<DisclosureSection title={m.people_roles_may_title()}>
	<table class="w-full">
		<caption class="sr-only">{m.people_abilities_caption()}</caption>
		<thead>
			<tr class="border-b">
				<th scope="col" class="py-2 text-left font-normal text-muted-foreground">
					{m.people_col_ability()}
				</th>
				{#each columns as role (role.key)}
					<th scope="col" class="w-32 px-1 py-2 font-medium max-sm:w-14 max-sm:text-xs">
						{role.name}
					</th>
				{/each}
			</tr>
		</thead>
		<tbody>
			{#each visibleAbilities(showTeams) as ability (ability.permission)}
				<tr class="border-b last:border-b-0">
					<th scope="row" class="py-2.5 pr-3 text-left font-normal">{ability.label()}</th>
					{#each columns as role (role.key)}
						<td class="py-2.5 text-center">
							{#if role.permissions.includes(ability.permission)}
								<Check class="mx-auto size-4 text-primary" aria-hidden="true" />
								<span class="sr-only">{m.people_yes()}</span>
							{:else}
								<span class="sr-only">{m.people_no()}</span>
							{/if}
						</td>
					{/each}
				</tr>
			{/each}
		</tbody>
	</table>
</DisclosureSection>
