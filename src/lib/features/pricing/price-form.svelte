<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import Combobox from '#lib/components/form/combobox.svelte';
	import DisclosureSection from '#lib/components/form/disclosure-section.svelte';
	import FormError from '#lib/components/form/form-error.svelte';
	import FormField from '#lib/components/form/form-field.svelte';
	import SelectField from '#lib/components/form/select-field.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import {
		actionProblem,
		focusFirstError,
		postAction
	} from '#lib/features/connections/post-action.ts';
	import type { EffectiveModelPrice } from '#lib/server/pricing.ts';
	import {
		advancedSummary,
		parsePriceForm,
		priceFormValues,
		type PriceFormErrors,
		type PriceFormField
	} from './price-form';
	import { formatRate, longThreshold, priceEntryFor } from './pricing';
	import { aroundSlot, SLOT } from '#lib/i18n.ts';
	import { m } from '#lib/paraglide/messages.js';

	let {
		model,
		prices,
		models,
		providers,
		onsaved,
		oncancel
	}: {
		/** '' lets the user choose one */
		model: string;
		prices: readonly EffectiveModelPrice[];
		/** names to suggest */
		models: readonly string[];
		providers: readonly { id: string; label: string }[];
		onsaved: (model: string) => void;
		oncancel: () => void;
	} = $props();

	const fixed = untrack(() => model !== '');
	let values = $state(untrack(() => priceFormValues(model, priceEntryFor(prices, model))));
	let form = $state<HTMLFormElement>();
	let advanced = $state(false);
	let pending = $state(false);
	let errors = $state<PriceFormErrors>({});
	let formError = $state<string | null>(null);

	const MAIN_FIELDS = ['model', 'inputPerMtok', 'outputPerMtok'];

	const current = $derived(values.model.trim() ? priceEntryFor(prices, values.model.trim()) : null);
	const inherited = $derived(current && current.model !== values.model.trim().toLowerCase());
	const [inheritsBefore, inheritsAfter] = $derived(
		aroundSlot(m.models_price_inherits({ link: SLOT }))
	);

	function chooseModel(next: string) {
		values.model = next;
		// typed prices are kept; an untouched form starts from what applies today
		if (values.inputPerMtok || values.outputPerMtok) return;
		values = priceFormValues(next, priceEntryFor(prices, next));
	}

	async function showErrors(next: PriceFormErrors) {
		errors = next;
		if (Object.keys(next).some((field) => !MAIN_FIELDS.includes(field))) advanced = true;
		await tick();
		focusFirstError(form);
	}

	/** On blur only what was typed is checked; an empty field may still be filled. */
	function checkField(field: PriceFormField) {
		const parsed = parsePriceForm((name) => values[name]);
		const message = parsed.ok || !values[field].trim() ? undefined : parsed.errors[field];
		errors = { ...errors, [field]: message };
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (pending) return;
		formError = null;
		const parsed = parsePriceForm((field) => values[field]);
		if (!parsed.ok) return showErrors(parsed.errors);
		errors = {};
		pending = true;
		const result = await postAction(`${resolve('/app/models')}?/setPrice`, { ...values });
		pending = false;
		if (result.type === 'success') return onsaved(parsed.input.model);
		const problem = actionProblem(result);
		if (problem.field) await showErrors({ [problem.field]: problem.message });
		else formError = problem.message;
	}
</script>

{#snippet number(field: PriceFormField, label: string, optional = false, hint?: string)}
	<FormField {label} {optional} {hint} error={errors[field]}>
		{#snippet children(control)}
			<Input
				{...control}
				bind:value={values[field]}
				inputmode="decimal"
				autocomplete="off"
				class="text-right tabular-nums"
				onblur={() => checkField(field)}
			/>
		{/snippet}
	</FormField>
{/snippet}

<form bind:this={form} class="grid min-w-0 grid-cols-1 gap-5" novalidate onsubmit={submit}>
	{#if fixed}
		{#if inherited && current}
			<p>
				{inheritsBefore}<span class="font-mono break-all">{current.model}</span>{inheritsAfter}
			</p>
		{/if}
	{:else}
		<FormField label={m.models_col_model()} error={errors.model} hint={modelHint}>
			{#snippet children(control)}
				<Combobox
					{...control}
					aria-label={values.model
						? m.models_model_named({ model: values.model })
						: m.models_col_model()}
					bind:value={() => values.model, chooseModel}
					options={models.map((value) => ({ value, label: value }))}
					placeholder={m.models_choose_model()}
					searchLabel={m.models_search_model()}
					allowCustom
					mono
				/>
			{/snippet}
		</FormField>
	{/if}
	<div class="grid grid-cols-2 items-start gap-3">
		{@render number('inputPerMtok', m.models_input())}
		{@render number('outputPerMtok', m.models_output())}
	</div>
	<p class="-mt-3 text-muted-foreground">{m.models_usd_per_mtok_note()}</p>
	<DisclosureSection
		title={m.connections_advanced()}
		summary={advancedSummary(values)}
		bind:open={advanced}
	>
		<FormField label={m.models_provider()} hint={m.models_provider_hint()}>
			{#snippet children(control)}
				<SelectField
					{...control}
					bind:value={values.provider}
					options={[
						{ value: '', label: m.models_not_set() },
						...providers.map((p) => ({ value: p.id, label: p.label }))
					]}
				/>
			{/snippet}
		</FormField>
		<div>
			<div class="grid items-start gap-3 sm:grid-cols-2">
				{@render number('cacheReadPerMtok', m.models_cache_read(), true)}
				{@render number('cacheWritePerMtok', m.models_cache_write(), true)}
			</div>
			<p class="mt-1.5 text-muted-foreground">
				{m.models_cache_blank()}
			</p>
		</div>
		<fieldset class="grid gap-3 border-t pt-4">
			<legend class="sr-only">{m.models_long_context()}</legend>
			<div aria-hidden="true">
				<p class="font-medium">{m.models_long_context()}</p>
				<p class="text-muted-foreground">
					{m.models_long_explainer()}
				</p>
			</div>
			{@render number(
				'longMinPromptTokens',
				m.models_threshold_label(),
				true,
				m.models_threshold_hint()
			)}
			<div class="grid items-start gap-3 sm:grid-cols-2">
				{@render number('longInputPerMtok', m.models_long_input(), true)}
				{@render number('longOutputPerMtok', m.models_long_output(), true)}
				{@render number('longCacheReadPerMtok', m.models_long_cache_read(), true)}
				{@render number('longCacheWritePerMtok', m.models_long_cache_write(), true)}
			</div>
		</fieldset>
		{@render number(
			'maxOutputTokens',
			m.models_largest_answer_tokens(),
			true,
			m.models_largest_answer_hint()
		)}
	</DisclosureSection>
	{#if !fixed && current && !inherited}
		<p class="text-muted-foreground">
			{current.longInputPerMtok === null
				? m.models_replaces_price({
						input: formatRate(current.inputPerMtok),
						output: formatRate(current.outputPerMtok)
					})
				: m.models_replaces_price_long({
						input: formatRate(current.inputPerMtok),
						output: formatRate(current.outputPerMtok),
						threshold: longThreshold(current).toLocaleString('en-US')
					})}
		</p>
	{/if}
	<FormError message={formError} />
	<div class="flex flex-wrap justify-end gap-2">
		<Button variant="outline" onclick={oncancel}>{m.connections_cancel()}</Button>
		<SubmitButton {pending}>{m.models_save_price()}</SubmitButton>
	</div>
</form>

{#snippet modelHint()}
	{m.models_model_hint()}
{/snippet}
