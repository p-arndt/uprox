<script lang="ts">
	import Combobox from '#lib/components/form/combobox.svelte';
	import FormField from '#lib/components/form/form-field.svelte';
	import SelectField from '#lib/components/form/select-field.svelte';
	import { m } from '#lib/paraglide/messages.js';

	let {
		value = $bindable(),
		projects,
		showTeams,
		error,
		hint
	}: {
		value: string;
		projects: readonly { id: string; name: string; teamName: string }[];
		showTeams: boolean;
		error?: string;
		hint?: string;
	} = $props();

	/** Beyond this a list is searched, not read. */
	const MAX_PLAIN = 10;

	// Team first, so projects of one team stand together and the search finds both.
	const options = $derived(
		projects
			.map((p) => ({ value: p.id, label: showTeams ? `${p.teamName} / ${p.name}` : p.name }))
			.sort((a, b) => a.label.localeCompare(b.label))
	);
</script>

<FormField label={m.tokens_label_project()} {error} {hint}>
	{#snippet children(control)}
		{#if options.length > MAX_PLAIN}
			<Combobox
				{...control}
				name="projectId"
				bind:value
				{options}
				placeholder={m.tokens_choose_project()}
				searchLabel={m.tokens_search_projects()}
			/>
		{:else}
			<SelectField
				{...control}
				name="projectId"
				bind:value
				{options}
				placeholder={m.tokens_choose_project()}
			/>
		{/if}
	{/snippet}
</FormField>
