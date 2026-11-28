<script lang="ts">
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import {
		LONG_CONTEXT_MIN_PROMPT_TOKENS,
		longThresholdLabel
	} from '#lib/features/pricing/pricing.ts';
	import SelectField from '#lib/components/form/select-field.svelte';
	import FormError from '#lib/components/form/form-error.svelte';

	const defaultThreshold = longThresholdLabel();
	const AUTO_READ = 'auto (0.1× input)';
	const AUTO_WRITE = 'auto (1.25× input)';

	let {
		open = $bindable(false),
		providers,
		/** preselect this provider when opened from a provider-filtered tab */
		defaultProvider = '',
		/** prefill the model name, e.g. from an unpriced model in the catalog */
		defaultModel = ''
	}: {
		open?: boolean;
		providers: { id: string; label: string }[];
		defaultProvider?: string;
		defaultModel?: string;
	} = $props();

	let provider = $state('');
	let model = $state('');
	// Kept local rather than read from the page's `form`, because inline row
	// overrides post to the same ?/create action and their errors must not
	// surface here.
	let message = $state<string | undefined>();
	let submitting = $state(false);

	// Seed the provider select from the active tab each time the dialog opens,
	// and drop any error left over from the last attempt.
	$effect(() => {
		if (open) {
			provider = defaultProvider;
			model = defaultModel;
			message = undefined;
		}
	});
	const providerOptions = $derived([
		{ value: '', label: '—' },
		...providers.map((p) => ({ value: p.id, label: p.label }))
	]);
</script>

{#snippet rateField(name: string, label: string, placeholder: string, required = false)}
	<div class="space-y-2">
		<Label for={name}>{label}</Label>
		<Input id={name} {name} type="number" step="0.0001" min="0" {placeholder} {required} />
	</div>
{/snippet}

<Dialog.Root bind:open>
	<Dialog.Content class="max-h-[calc(100dvh-2rem)] overflow-y-auto">
		<Dialog.Header>
			<Dialog.Title>Add model price</Dialog.Title>
			<Dialog.Description>Prices are in USD per 1,000,000 tokens.</Dialog.Description>
		</Dialog.Header>
		<form
			method="post"
			action="?/create"
			class="space-y-4"
			use:enhance={() => {
				submitting = true;
				message = undefined;
				return async ({ result, update }) => {
					submitting = false;
					if (result.type === 'success') {
						await update();
						open = false;
						toast.success('Model price added');
					} else if (result.type === 'failure') {
						message = String(result.data?.message ?? 'Could not add the model');
					} else if (result.type === 'error') {
						message = result.error?.message ?? 'Something went wrong';
					} else {
						await update();
					}
				};
			}}
		>
			<div class="space-y-2">
				<Label for="model">Model</Label>
				<Input id="model" name="model" bind:value={model} placeholder="gpt-4o" required />
				<p class="text-xs text-muted-foreground">
					Matched by longest prefix, e.g. <code>gpt-4o</code> covers
					<code>gpt-4o-2024-08-06</code>.
				</p>
			</div>
			<div class="space-y-2">
				<Label for="provider">Provider (optional)</Label>
				<SelectField
					id="provider"
					name="provider"
					bind:value={provider}
					options={providerOptions}
					fallback="—"
				/>
			</div>
			<div class="grid grid-cols-2 gap-4">
				{@render rateField('inputPerMtok', 'Input $ / 1M', '2.5', true)}
				{@render rateField('outputPerMtok', 'Output $ / 1M', '10', true)}
			</div>
			<div class="grid grid-cols-2 gap-4">
				{@render rateField('cacheReadPerMtok', 'Cache read $ / 1M', AUTO_READ)}
				{@render rateField('cacheWritePerMtok', 'Cache write $ / 1M', AUTO_WRITE)}
			</div>
			<p class="text-xs text-muted-foreground">
				Cache prices are optional — leave blank to fall back to a multiple of the input price (read
				0.1×, write 1.25×). Cache writes apply to Anthropic and GPT-5.6 or later; elsewhere a
				written token bills as plain input.
			</p>

			<div class="space-y-3 rounded-lg border p-3">
				<p class="text-xs text-muted-foreground">
					Long context (optional) — rates billed for the whole request once its prompt reaches the
					threshold ({defaultThreshold} tokens unless set). Leave the input rate blank for models with
					a single rate card.
				</p>
				<div class="space-y-2">
					<Label for="longMinPromptTokens">Threshold (prompt tokens)</Label>
					<Input
						id="longMinPromptTokens"
						name="longMinPromptTokens"
						type="number"
						step="1"
						min="1"
						placeholder={String(LONG_CONTEXT_MIN_PROMPT_TOKENS)}
					/>
				</div>
				<div class="grid grid-cols-2 gap-4">
					{@render rateField('longInputPerMtok', 'Input $ / 1M', 'none')}
					{@render rateField('longOutputPerMtok', 'Output $ / 1M', 'none')}
					{@render rateField('longCacheReadPerMtok', 'Cache read $ / 1M', AUTO_READ)}
					{@render rateField('longCacheWritePerMtok', 'Cache write $ / 1M', AUTO_WRITE)}
				</div>
			</div>
			<FormError {message} />
			<Dialog.Footer>
				<Button type="submit" disabled={submitting}>
					{submitting ? 'Adding…' : 'Add model'}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
