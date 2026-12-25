<script lang="ts">
	import Combobox from '#lib/components/form/combobox.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import FormField from '#lib/components/form/form-field.svelte';

	let {
		value = $bindable(),
		environments,
		error
	}: { value: string; environments: readonly string[]; error?: string } = $props();
</script>

<FormField label={m.tokens_label_environment()} {error} hint={m.tokens_environment_hint()}>
	{#snippet children(control)}
		<Combobox
			{...control}
			name="environment"
			bind:value
			options={environments.map((e) => ({ value: e, label: e }))}
			searchLabel={m.tokens_environment_search()}
			allowCustom
		/>
	{/snippet}
</FormField>
