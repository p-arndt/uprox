<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import {
		inlineLimitsFromRow,
		type InlineLimitRow
	} from '#lib/features/templates/inline-limits.ts';
	import ProjectForm, { type ProjectFormValues } from '../project-form.svelte';
	import { actionError, type ActionResult } from '../project-display';

	type FormProps = ComponentProps<typeof ProjectForm>;

	// The project's existing edit form, opened from the hub header and the limits tab.
	let {
		open = $bindable(false),
		project,
		options,
		form
	}: {
		open: boolean;
		project: {
			id: string;
			name: string;
			type: string;
			description: string | null;
			teamId: string | null;
		} & InlineLimitRow;
		options: {
			defaults: FormProps['defaults'];
			modelSuggestions: string[];
			templates: FormProps['templates'];
			providers: FormProps['providers'];
			teams: { id: string; name: string }[];
			manageableTeamIds: string[];
		};
		form: ActionResult | null | undefined;
	} = $props();

	// The result whose dialog the user closed; keeps its error from reappearing on reopen.
	let dismissed = $state<ActionResult | null>(null);
	const message = $derived(actionError(form, 'updateProject', dismissed));

	// Rebuilt on each open so a cancelled edit does not linger.
	const values = $derived<ProjectFormValues>({
		id: project.id,
		name: project.name,
		type: project.type,
		description: project.description ?? '',
		teamId: project.teamId ?? '',
		...inlineLimitsFromRow(project)
	});
</script>

<Dialog.Root
	bind:open
	onOpenChange={(v) => {
		if (!v) dismissed = form ?? null;
	}}
>
	<Dialog.Content class="max-h-[88vh] overflow-y-auto sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>Edit project</Dialog.Title>
			<Dialog.Description
				>Changes apply immediately to all tokens in this project.</Dialog.Description
			>
		</Dialog.Header>
		{#if open}
			<ProjectForm
				defaults={options.defaults}
				modelSuggestions={options.modelSuggestions}
				action="?/updateProject"
				submitLabel="Save changes"
				idPrefix="svc-detail-edit"
				sandbox={project.type === 'sandbox'}
				{values}
				templates={options.templates}
				providers={options.providers}
				teams={options.teams}
				manageableTeamIds={options.manageableTeamIds}
				{message}
			/>
		{/if}
	</Dialog.Content>
</Dialog.Root>
