<script lang="ts">
	import EntityDialog from '#lib/components/form/entity-dialog.svelte';
	import TemplateForm, {
		type TemplateFormValues
	} from '#lib/features/templates/components/template-form.svelte';

	let {
		editing,
		providers,
		modelSuggestions,
		message,
		onClose
	}: {
		/** the template being edited, or null when the dialog is closed */
		editing: TemplateFormValues | null;
		providers: { id: string; label: string }[];
		modelSuggestions: string[];
		/** the update action's error, shown inline while this dialog is open */
		message?: string;
		onClose: () => void;
	} = $props();
</script>

<EntityDialog
	open={editing !== null}
	{onClose}
	title="Edit template"
	description="Forms that applied this template keep the values they copied. Only forms applied from now on see this change."
	class="max-h-[88vh] overflow-y-auto sm:max-w-lg"
>
	{#if editing}
		{#key editing.id}
			<TemplateForm
				{providers}
				action="?/update"
				submitLabel="Save template"
				idPrefix="edit"
				values={editing}
				{modelSuggestions}
				{message}
			/>
		{/key}
	{/if}
</EntityDialog>
