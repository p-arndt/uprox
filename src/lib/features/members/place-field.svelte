<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import Combobox from '#lib/components/form/combobox.svelte';
	import FormField from '#lib/components/form/form-field.svelte';
	import SelectField from '#lib/components/form/select-field.svelte';
	import type { PlaceOption } from './places';

	let {
		value = $bindable(),
		places,
		hint,
		error
	}: { value: string; places: PlaceOption[]; hint?: string; error?: string } = $props();
</script>

{#if places.length > 1}
	<FormField label={m.people_where_label()} {hint} {error}>
		{#snippet children(control)}
			{#if places.length > 10}
				<Combobox
					{...control}
					name="scope"
					bind:value
					options={places}
					searchLabel={m.people_search_places()}
				/>
			{:else}
				<SelectField {...control} name="scope" bind:value options={places} />
			{/if}
		{/snippet}
	</FormField>
{:else}
	<input type="hidden" name="scope" {value} />
{/if}
