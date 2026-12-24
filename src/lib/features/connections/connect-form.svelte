<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import DisclosureSection from '#lib/components/form/disclosure-section.svelte';
	import FormError from '#lib/components/form/form-error.svelte';
	import FormField from '#lib/components/form/form-field.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import {
		addressError,
		addressHint,
		defaultLabel,
		slugFromLabel,
		type ExistingConnection,
		type ProviderInfo
	} from './connections';
	import { focusFirstField } from './focus';
	import KeyFields from './key-fields.svelte';
	import { actionProblem, focusFirstError, postAction } from './post-action';
	import ResponsesSwitch from './responses-switch.svelte';

	let {
		provider,
		existing,
		testing,
		onsaved,
		onback
	}: {
		provider: ProviderInfo;
		existing: readonly ExistingConnection[];
		/** the connection is saved and the parent tests it */
		testing: boolean;
		onsaved: (connection: { id: string; slug: string; label: string }) => void;
		/** back to the provider list */
		onback: () => void;
	} = $props();

	const ADVANCED_FIELDS = ['label', 'slug', 'priority'];

	let form = $state<HTMLFormElement>();
	let saving = $state(false);
	let address = $state('');
	let label = $state(untrack(() => defaultLabel(provider, existing)));
	let slug = $state(untrack(() => slugFromLabel(label)));
	let slugEdited = $state(false);
	let priority = $state('0');
	let advanced = $state(false);
	let errors = $state<Record<string, string>>({});
	let formError = $state<string | null>(null);

	// Two accounts of one provider are told apart by these, so they are not optional details.
	const second = $derived(existing.some((c) => c.provider === provider.id));
	const busy = $derived(saving || testing);

	async function showErrors(next: Record<string, string>) {
		errors = next;
		if (Object.keys(next).some((field) => ADVANCED_FIELDS.includes(field))) advanced = true;
		await tick();
		focusFirstError(form);
	}

	function check(data: FormData): Record<string, string> {
		const found: Record<string, string> = {};
		const wrongAddress = addressError(provider, address);
		if (wrongAddress) found.baseUrl = wrongAddress;
		if (!provider.optionalAuth && !String(data.get('key') ?? '').trim()) {
			found.key = 'Enter the API key';
		}
		if (!label.trim()) found.label = 'Enter a label';
		return found;
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (busy || !form) return;
		const data = new FormData(form);
		formError = null;
		const found = check(data);
		if (Object.keys(found).length) return showErrors(found);
		errors = {};
		saving = true;
		const result = await postAction(`${resolve('/app/connections')}?/create`, data);
		saving = false;
		if (result.type === 'success' && result.data) {
			onsaved(result.data.connection);
			return;
		}
		const problem = actionProblem(result);
		if (problem.field) await showErrors({ [problem.field]: problem.message });
		else formError = problem.message;
	}
</script>

{#snippet naming()}
	<FormField label="Label" error={errors.label}>
		{#snippet children(control)}
			<Input
				{...control}
				name="label"
				bind:value={label}
				autocomplete="off"
				oninput={() => {
					if (!slugEdited) slug = slugFromLabel(label);
				}}
			/>
		{/snippet}
	</FormField>
	<FormField label="Slug" error={errors.slug} hint={slugHint}>
		{#snippet children(control)}
			<Input
				{...control}
				name="slug"
				bind:value={slug}
				autocomplete="off"
				spellcheck={false}
				class="font-mono"
				oninput={() => (slugEdited = slug !== '')}
			/>
		{/snippet}
	</FormField>
{/snippet}

{#snippet slugHint()}
	Used in model names: <span class="font-mono break-all">{slug || 'slug'}/model</span>
{/snippet}

<form
	bind:this={form}
	class="grid min-w-0 grid-cols-1 gap-5"
	novalidate
	onsubmit={submit}
	{@attach focusFirstField}
>
	<input type="hidden" name="provider" value={provider.id} />
	{#if provider.requiresEndpoint}
		<FormField label="Address" error={errors.baseUrl} hint={addressHint(provider.id)}>
			{#snippet children(control)}
				<Input
					{...control}
					name="baseUrl"
					type="url"
					bind:value={address}
					autocomplete="off"
					spellcheck={false}
					onblur={() => {
						if (address.trim()) errors.baseUrl = addressError(provider, address) ?? '';
					}}
				/>
			{/snippet}
		</FormField>
	{/if}
	<KeyFields {provider} error={errors.key} userError={errors.user} />
	{#if second}{@render naming()}{/if}
	<DisclosureSection
		title="Advanced"
		summary={second ? `Priority ${priority || 0}` : `${label}, priority ${priority || 0}`}
		bind:open={advanced}
	>
		{#if !second}{@render naming()}{/if}
		<FormField
			label="Priority"
			error={errors.priority}
			hint="When several connections serve a model, the highest priority is used."
		>
			{#snippet children(control)}
				<Input
					{...control}
					name="priority"
					bind:value={priority}
					inputmode="numeric"
					autocomplete="off"
					class="max-w-28 text-right tabular-nums"
				/>
			{/snippet}
		</FormField>
		{#if provider.configurableResponses}<ResponsesSwitch />{/if}
	</DisclosureSection>
	<FormError message={formError} />
	<div class="flex flex-wrap justify-end gap-2">
		<Button variant="outline" disabled={busy} onclick={onback}>Back</Button>
		<Button type="submit" class="min-w-24 aria-disabled:cursor-progress" aria-disabled={busy}>
			{saving ? 'Saving…' : testing ? 'Testing…' : 'Connect'}
		</Button>
	</div>
	<p class="sr-only" role="status">{saving ? 'Saving' : testing ? 'Testing' : ''}</p>
</form>
