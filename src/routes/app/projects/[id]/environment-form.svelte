<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import FormError from '#lib/components/form/form-error.svelte';
	import FieldLabel from '#lib/components/form/field-label.svelte';
	import SelectField from '#lib/components/form/select-field.svelte';
	import InlineLimitsFields from '#lib/features/templates/components/inline-limits-fields.svelte';
	import type { InlineLimitRow, InlineLimitValues } from '#lib/features/templates/inline-limits.ts';
	import {
		inheritedForEnvironmentForm,
		type InstanceDefaults,
		type ProjectLayerRow
	} from '#lib/features/templates/effective-config.ts';

	export interface EnvironmentFormValues extends InlineLimitValues {
		id?: string;
		name: string;
		/** '' = the provider's default key */
		providerSecretId: string;
	}

	let {
		action,
		submitLabel,
		idPrefix,
		values,
		project,
		templates,
		providers,
		secretOptions = [],
		defaults,
		modelSuggestions = [],
		message
	}: {
		action: string;
		submitLabel: string;
		idPrefix: string;
		values: EnvironmentFormValues;
		/** the owning project, so blank limits show what they inherit from it */
		project: ProjectLayerRow;
		/** saved templates for the "Apply template" menu */
		templates: (InlineLimitRow & { id: string; name: string })[];
		providers: { id: string; label: string }[];
		/** upstream-key options; only passed when a provider has more than one key */
		secretOptions?: {
			id: string;
			providerLabel: string;
			label: string | null;
			hint: string | null;
		}[];
		defaults: InstanceDefaults;
		modelSuggestions?: string[];
		message?: string | null;
	} = $props();

	const id = (field: string) => `${idPrefix}-${field}`;
	let pending = $state(false);
	let providerSecretId = $state(untrack(() => values.providerSecretId));
	const inherited = $derived(inheritedForEnvironmentForm({ project, defaults }));
	const secretSelectOptions = $derived([
		{ value: '', label: "Each provider's default key" },
		...secretOptions.map((s) => ({
			value: s.id,
			label: `${s.providerLabel} — ${s.label || `••••${s.hint}`}`
		}))
	]);
</script>

<form
	method="post"
	{action}
	class="space-y-4"
	use:enhance={() => {
		pending = true;
		return async ({ update }) => {
			try {
				await update({ reset: false });
			} finally {
				pending = false;
			}
		};
	}}
>
	{#if values.id}
		<input type="hidden" name="id" value={values.id} />
	{/if}

	<div class="space-y-2">
		<Label for={id('name')}>Name</Label>
		<Input id={id('name')} name="name" placeholder="staging" value={values.name} required />
	</div>

	<!-- without a picker the pin is carried over, so saving limits never silently unpins -->
	{#if secretOptions.length === 0}
		<input type="hidden" name="providerSecretId" value={providerSecretId} />
	{/if}

	{#if secretOptions.length > 0}
		<div class="space-y-2">
			<FieldLabel
				for={id('providerSecretId')}
				label="Upstream key"
				hint="Pin which provider key this environment uses, e.g. a staging Azure resource."
			/>
			<SelectField
				id={id('providerSecretId')}
				name="providerSecretId"
				bind:value={providerSecretId}
				options={secretSelectOptions}
			/>
		</div>
	{/if}

	<Separator />

	<InlineLimitsFields
		{modelSuggestions}
		{providers}
		{values}
		{templates}
		{inherited}
		idPrefix={id('inline')}
		scope="environment"
	/>

	<FormError {message} />

	<Dialog.Footer>
		<Button type="submit" disabled={pending}>
			{#if pending}<Spinner />{/if}
			{submitLabel}
		</Button>
	</Dialog.Footer>
</form>
