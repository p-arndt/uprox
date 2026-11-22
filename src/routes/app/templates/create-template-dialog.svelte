<script lang="ts">
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import TemplateForm, {
		type TemplateFormValues
	} from '#lib/features/templates/components/template-form.svelte';
	import Plus from '@lucide/svelte/icons/plus';

	// The "New template" button and its create dialog.

	let {
		open = $bindable(false),
		providers,
		modelSuggestions,
		message
	}: {
		open?: boolean;
		providers: { id: string; label: string }[];
		modelSuggestions: string[];
		/** the create action's error, shown inline while this dialog is open */
		message?: string;
	} = $props();

	const createValues: TemplateFormValues = {
		name: '',
		allowedProviders: [],
		allowedModels: '',
		preferredProvider: '',
		rateLimitPerMinute: 0,
		dailyBudgetUsd: 0,
		monthlyBudgetUsd: 0,
		cacheTtlSeconds: ''
	};
</script>

<Dialog.Root bind:open>
	<Dialog.Trigger>
		{#snippet child({ props })}
			<Button {...props}><Plus class="size-4" /> New template</Button>
		{/snippet}
	</Dialog.Trigger>
	<Dialog.Content class="max-h-[88vh] overflow-y-auto sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>Create template</Dialog.Title>
			<Dialog.Description>
				Forms apply this template by copying its values. Nothing stays linked to it afterwards.
			</Dialog.Description>
		</Dialog.Header>
		<TemplateForm
			{providers}
			action="?/create"
			submitLabel="Create template"
			idPrefix="create"
			values={createValues}
			{modelSuggestions}
			{message}
			resetOnSuccess
		/>
	</Dialog.Content>
</Dialog.Root>
