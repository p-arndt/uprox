<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import {
		inlineLimitsFromRow,
		type InlineLimitRow
	} from '#lib/features/templates/inline-limits.ts';
	import EnvironmentForm, { type EnvironmentFormValues } from './environment-form.svelte';
	import { actionError, type ActionResult } from '../project-display';

	type FormProps = ComponentProps<typeof EnvironmentForm>;

	// The environment limits form from the environments section, opened from the limits tab.
	let {
		target = $bindable(null),
		project,
		templates,
		providers,
		secretOptions,
		defaults,
		modelSuggestions,
		form
	}: {
		/** the environment being edited; closing the dialog clears it */
		target:
			| ({
					id: string;
					name: string;
					providerSecretId: string | null;
			  } & InlineLimitRow)
			| null;
		project: FormProps['project'];
		templates: FormProps['templates'];
		providers: FormProps['providers'];
		secretOptions: FormProps['secretOptions'];
		defaults: FormProps['defaults'];
		modelSuggestions: string[];
		form: ActionResult | null | undefined;
	} = $props();

	const message = $derived(actionError(form, 'updateEnvironment'));

	const values = $derived<EnvironmentFormValues | null>(
		target
			? {
					id: target.id,
					name: target.name,
					providerSecretId: target.providerSecretId ?? '',
					...inlineLimitsFromRow(target)
				}
			: null
	);
</script>

<Dialog.Root
	open={target !== null}
	onOpenChange={(v) => {
		if (!v) target = null;
	}}
>
	<Dialog.Content class="max-h-[88vh] overflow-y-auto sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>Edit “{target?.name}” limits</Dialog.Title>
			<Dialog.Description>
				Blank fields inherit from the project. Tokens in this environment follow these changes at
				once.
			</Dialog.Description>
		</Dialog.Header>
		{#if target && values}
			<EnvironmentForm
				action="?/updateEnvironment"
				submitLabel="Save changes"
				idPrefix="env-limits-{target.id}"
				{values}
				{project}
				{templates}
				{providers}
				{secretOptions}
				{defaults}
				{modelSuggestions}
				{message}
			/>
		{/if}
	</Dialog.Content>
</Dialog.Root>
