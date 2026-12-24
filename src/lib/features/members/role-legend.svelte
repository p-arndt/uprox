<script lang="ts">
	import Definition from '$lib/components/data/definition.svelte';
	import DefinitionList from '$lib/components/data/definition-list.svelte';
	import DisclosureSection from '$lib/components/form/disclosure-section.svelte';
	import type { RoleView } from '$lib/server/members';
	import { roleSummaries, type RoleSummary } from './role-summary';

	let { roles, showTeams }: { roles: RoleView[]; showTeams: boolean } = $props();

	const list = new Intl.ListFormat('en', { type: 'conjunction' });
	const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

	function sentence({ abilities, includes }: RoleSummary): string {
		const text = list.format(abilities.map(lower));
		if (!includes) return `Can ${text}.`;
		const article = /^[aeiou]/i.test(includes) ? 'an' : 'a';
		const base = `Can do everything ${article} ${includes} can`;
		return text ? `${base}, and also ${text}.` : `${base}.`;
	}
</script>

<DisclosureSection title="What the roles may do">
	<DefinitionList>
		{#each roleSummaries(roles, showTeams) as role (role.key)}
			<Definition term={role.name}>
				<span class="block max-w-[68ch]">{sentence(role)}</span>
			</Definition>
		{/each}
	</DefinitionList>
</DisclosureSection>
