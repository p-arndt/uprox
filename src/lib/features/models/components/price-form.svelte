<script lang="ts">
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import FormError from '#lib/components/form/form-error.svelte';
	import {
		LONG_CONTEXT_MIN_PROMPT_TOKENS,
		longThresholdLabel
	} from '#lib/features/pricing/pricing.ts';

	// Edits one model's rate card in place. A custom price posts to ?/update by id;
	// a platform default posts to ?/create, which is how an override is born.

	const defaultThreshold = longThresholdLabel();

	let {
		action,
		model,
		provider = '',
		id = null,
		values,
		onsaved,
		oncancel
	}: {
		action: '?/create' | '?/update';
		model: string;
		/** the stored provider id, carried through unchanged */
		provider?: string;
		/** the custom row's id, required for ?/update */
		id?: string | null;
		/** the current rates as form strings, keyed by field name */
		values: Record<string, string>;
		onsaved: () => void;
		oncancel: () => void;
	} = $props();

	let message = $state<string | undefined>();
	let submitting = $state(false);
</script>

{#snippet rate(name: string, label: string, required: boolean, placeholder?: string)}
	<div class="space-y-2">
		<Label for="{name}-{model}">{label}</Label>
		<Input
			id="{name}-{model}"
			{name}
			type="number"
			step="0.0001"
			min="0"
			{placeholder}
			{required}
			value={values[name] ?? ''}
			class="h-8 rounded-lg text-right"
		/>
	</div>
{/snippet}

<form
	method="post"
	{action}
	class="space-y-4"
	use:enhance={() => {
		submitting = true;
		message = undefined;
		return async ({ result, update }) => {
			submitting = false;
			if (result.type === 'success') {
				await update();
				toast.success(`Saved price for ${model}`);
				onsaved();
			} else if (result.type === 'failure') {
				// the draft stays in the inputs, so nothing typed is lost
				message = String(result.data?.message ?? 'Could not save the price');
			} else if (result.type === 'error') {
				message = result.error?.message ?? 'Something went wrong';
			} else {
				await update();
			}
		};
	}}
>
	{#if action === '?/update' && id}
		<input type="hidden" name="id" value={id} />
	{:else}
		<input type="hidden" name="model" value={model} />
	{/if}
	<input type="hidden" name="provider" value={provider} />

	<div class="grid grid-cols-2 gap-4">
		{@render rate('inputPerMtok', 'Input $ / 1M', true, '2.5')}
		{@render rate('outputPerMtok', 'Output $ / 1M', true, '10')}
		{@render rate('cacheReadPerMtok', 'Cache read $ / 1M', false, 'auto')}
		{@render rate('cacheWritePerMtok', 'Cache write $ / 1M', false, 'auto')}
	</div>
	<p class="text-xs text-muted-foreground">
		Cache prices are optional. Leave them blank to fall back to a multiple of the input price (read
		0.1×, write 1.25×).
	</p>

	<div class="space-y-3 rounded-lg border p-3">
		<p class="text-xs text-muted-foreground">
			Long context (optional): these rates bill the whole request once its prompt reaches the
			threshold ({defaultThreshold} tokens unless set). Leave the input rate blank for a model with a
			single rate card.
		</p>
		<div class="space-y-2">
			<Label for="longMinPromptTokens-{model}">Threshold (prompt tokens)</Label>
			<Input
				id="longMinPromptTokens-{model}"
				name="longMinPromptTokens"
				type="number"
				step="1"
				min="1"
				placeholder={String(LONG_CONTEXT_MIN_PROMPT_TOKENS)}
				value={values.longMinPromptTokens ?? ''}
				class="h-8 rounded-lg text-right"
			/>
		</div>
		<div class="grid grid-cols-2 gap-4">
			{@render rate('longInputPerMtok', 'Input $ / 1M', false)}
			{@render rate('longOutputPerMtok', 'Output $ / 1M', false)}
			{@render rate('longCacheReadPerMtok', 'Cache read $ / 1M', false, 'auto')}
			{@render rate('longCacheWritePerMtok', 'Cache write $ / 1M', false, 'auto')}
		</div>
	</div>

	<FormError {message} />
	<div class="flex justify-end gap-2">
		<Button type="button" variant="ghost" disabled={submitting} onclick={oncancel}>Cancel</Button>
		<Button type="submit" disabled={submitting}>
			{submitting ? 'Saving…' : 'Save price'}
		</Button>
	</div>
</form>
