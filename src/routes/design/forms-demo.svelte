<script lang="ts">
	import CheckboxGroup from '#lib/components/form/checkbox-group.svelte';
	import Combobox from '#lib/components/form/combobox.svelte';
	import ConfirmAction from '#lib/components/form/confirm-action.svelte';
	import DisclosureSection from '#lib/components/form/disclosure-section.svelte';
	import EntityDialog from '#lib/components/form/entity-dialog.svelte';
	import FormError from '#lib/components/form/form-error.svelte';
	import FormField from '#lib/components/form/form-field.svelte';
	import MultiSelect from '#lib/components/form/multi-select.svelte';
	import SelectField from '#lib/components/form/select-field.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import Section from '#lib/components/layout/section.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { MODELS } from './sample';

	let name = $state('');
	let submitted = $state(false);
	let environment = $state('production');
	let model = $state('claude-opus-5-6');
	let allowed = $state(['claude-opus-5-6', 'gpt-6.2-sol', 'claude-*']);
	let dialog = $state(false);
	const nameError = $derived(
		submitted && !name.trim() ? 'Enter a name, for example checkout-api.' : null
	);
</script>

<Section title="Form" description="Fields, inline errors and the pending button." split>
	<form
		class="grid max-w-md gap-5"
		novalidate
		onsubmit={(event) => {
			event.preventDefault();
			submitted = true;
		}}
	>
		<FormField label="Name" error={nameError}>
			{#snippet children(control)}<Input {...control} bind:value={name} />{/snippet}
		</FormField>
		<FormField label="Environment" hint="A label for filtering. It does not change limits.">
			{#snippet children(control)}
				<SelectField
					{...control}
					bind:value={environment}
					options={['production', 'staging', 'development'].map((v) => ({ value: v, label: v }))}
				/>
			{/snippet}
		</FormField>
		<DisclosureSection title="Advanced" summary="3 models, $50.00 a month">
			<FormField
				label="Allowed models"
				optional
				hint="Type a pattern such as claude-* to allow a family."
			>
				{#snippet children(control)}
					<MultiSelect
						{...control}
						name="models"
						bind:values={allowed}
						options={MODELS}
						placeholder="All models"
						searchLabel="Search models"
						allowCustom
						mono
					/>
				{/snippet}
			</FormField>
			<FormField label="Default model" optional>
				{#snippet children(control)}
					<Combobox
						{...control}
						name="model"
						bind:value={model}
						options={MODELS}
						searchLabel="Search models"
						mono
					/>
				{/snippet}
			</FormField>
			<FormField label="Monthly budget in USD" optional class="max-w-40">
				{#snippet children(control)}
					<Input {...control} inputmode="decimal" value="50.00" class="text-right tabular-nums" />
				{/snippet}
			</FormField>
			<CheckboxGroup
				name="endpoints"
				legend="Endpoints"
				options={['Responses', 'Messages', 'Chat', 'Embeddings'].map((v) => ({
					value: v,
					label: v
				}))}
				selected={['Responses', 'Messages']}
			/>
		</DisclosureSection>
		<FormField label="Note" optional>
			{#snippet children(control)}<Textarea {...control} />{/snippet}
		</FormField>
		<div class="flex flex-wrap gap-2">
			<SubmitButton>Create token</SubmitButton>
			<SubmitButton pending>Create token</SubmitButton>
			<Button variant="outline">Cancel</Button>
		</div>
		<FormError message="The project was deleted while you were editing. Pick another one." />
	</form>
</Section>

<Section title="Buttons and dialogs" split>
	<div class="flex flex-wrap items-center gap-2">
		<Button>Primary</Button>
		<Button variant="outline">Outline</Button>
		<Button variant="ghost">Ghost</Button>
		<Button disabled>Disabled</Button>
		<Button variant="outline" onclick={() => (dialog = true)}>Open dialog</Button>
		<ConfirmAction
			title="Delete connection azure-eu?"
			description="Models that only this connection serves return 404 at once. This cannot be undone."
			actionLabel="Delete connection"
			action="?/delete"
			confirmName="azure-eu"
		>
			{#snippet trigger({ props })}
				<Button {...props} variant="destructive">Delete connection</Button>
			{/snippet}
		</ConfirmAction>
	</div>
	<EntityDialog
		open={dialog}
		onClose={() => (dialog = false)}
		title="Edit limits of checkout-api"
		description="A token can only narrow what its project allows."
	>
		<FormField label="Requests per minute" optional hint="The project allows 600.">
			{#snippet children(control)}<Input {...control} inputmode="numeric" />{/snippet}
		</FormField>
		<div class="flex justify-end gap-2">
			<Button variant="outline" onclick={() => (dialog = false)}>Cancel</Button>
			<Button>Save limits</Button>
		</div>
	</EntityDialog>
</Section>
