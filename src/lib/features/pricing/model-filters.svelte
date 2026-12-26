<script lang="ts">
	import SearchInput from '#lib/components/form/search-input.svelte';
	import SelectField from '#lib/components/form/select-field.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { ModelView } from './catalog';
	import { m } from '#lib/paraglide/messages.js';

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
		label={m.models_search()}
		bind:value={() => view.q, (q) => onchange({ q })}
		class="w-full sm:w-60"
	/>
	<SelectField
		aria-label={m.models_filter_provider()}
		value={view.provider}
		options={[
			{ value: '', label: m.models_all_providers() },
			...providers.map((p) => ({ value: p.id, label: p.label }))
		]}
		onValueChange={(provider) => onchange({ provider })}
		class="toolbar-control w-auto max-sm:w-full"
	/>
	{#if showUnavailable}
		<SelectField
			aria-label={m.models_filter_which()}
			value={view.all ? 'all' : ''}
			options={[
				{ value: '', label: m.models_available() },
				{ value: 'all', label: m.models_all_known() }
			]}
			onValueChange={(show) => onchange({ show })}
			class="toolbar-control w-auto max-sm:flex-1"
		/>
	{/if}
	<SelectField
		aria-label={m.models_filter_context()}
		value={view.card === 'long' ? 'long' : ''}
		options={[
			{ value: '', label: m.models_standard_context() },
			{ value: 'long', label: m.models_long_context() }
		]}
		onValueChange={(card) => onchange({ card })}
		class="toolbar-control w-auto max-sm:flex-1"
	/>
	{#if filtered}
		<Button variant="ghost" onclick={() => onchange({ q: '', provider: '', show: '', card: '' })}>
			{m.models_clear_filters()}
		</Button>
	{/if}
</div>
