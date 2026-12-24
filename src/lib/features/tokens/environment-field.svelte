<script lang="ts">
	import Combobox from '#lib/components/form/combobox.svelte';
	import FormField from '#lib/components/form/form-field.svelte';

	let {
		value = $bindable(),
		environments,
		error
	}: { value: string; environments: readonly string[]; error?: string } = $props();
</script>

<FormField label="Environment" {error} hint="A label for filtering. It sets no limits.">
	{#snippet children(control)}
		<Combobox
			{...control}
			name="environment"
			bind:value
			options={environments.map((e) => ({ value: e, label: e }))}
			searchLabel="Search or type a new one"
			allowCustom
		/>
	{/snippet}
</FormField>
