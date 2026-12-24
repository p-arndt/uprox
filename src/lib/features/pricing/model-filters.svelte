<script lang="ts">
	import SearchInput from '#lib/components/form/search-input.svelte';
	import SelectField from '#lib/components/form/select-field.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { ModelView } from './catalog';

	let {
		view,
		providers,
		showUnavailable,
		onchange
	}: {
		view: ModelView;
		/** providers that have at least one model */
		providers: { id: string; label: string }[];
		/** false while it is unknown which models are available */
		showUnavailable: boolean;
		/** search parameters to set; '' removes one */
		onchange: (changes: Record<string, string>) => void;
	} = $props();

	const filtered = $derived(
		view.q !== '' || view.provider !== '' || view.all || view.card === 'long'
	);
</script>

<div class="flex flex-wrap items-center gap-2">
	<SearchInput
		label="Search models"
		bind:value={() => view.q, (q) => onchange({ q })}
		class="w-full sm:w-60"
	/>
	<SelectField
		aria-label="Provider"
		value={view.provider}
		options={[
			{ value: '', label: 'All providers' },
			...providers.map((p) => ({ value: p.id, label: p.label }))
		]}
		onValueChange={(provider) => onchange({ provider })}
		class="w-44 max-sm:w-full"
	/>
	{#if showUnavailable}
		<SelectField
			aria-label="Which models"
			value={view.all ? 'all' : ''}
			options={[
				{ value: '', label: 'Available' },
				{ value: 'all', label: 'All known' }
			]}
			onValueChange={(show) => onchange({ show })}
			class="w-32 max-sm:flex-1"
		/>
	{/if}
	<SelectField
		aria-label="Context"
		value={view.card === 'long' ? 'long' : ''}
		options={[
			{ value: '', label: 'Standard context' },
			{ value: 'long', label: 'Long context' }
		]}
		onValueChange={(card) => onchange({ card })}
		class="w-44 max-sm:flex-1"
	/>
	{#if filtered}
		<Button variant="ghost" onclick={() => onchange({ q: '', provider: '', show: '', card: '' })}>
			Clear filters
		</Button>
	{/if}
</div>
