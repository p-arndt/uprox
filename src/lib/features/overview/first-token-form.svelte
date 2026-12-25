<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import FormError from '#lib/components/form/form-error.svelte';
	import FormField from '#lib/components/form/form-field.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import { Input } from '#lib/components/ui/input/index.js';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';
	import ProjectField from '#lib/features/tokens/project-field.svelte';
	import type { TokenSecret } from '#lib/features/tokens/token-form.ts';

	let {
		projects,
		focus,
		oncreated
	}: {
		/** those the user may create tokens in */
		projects: { id: string; name: string; teamName: string }[];
		/** the step before was just finished on this page */
		focus: boolean;
		oncreated: (token: TokenSecret) => void | Promise<void>;
	} = $props();

	const submission = new FormState();
	let name = $state('');
	let projectId = $state('');
	const asksProject = $derived(projects.length > 1);

	const nameProblem = () => (name.trim() ? undefined : m.overview_name_required());
	const validate = () => ({
		name: nameProblem(),
		projectId: asksProject && !projectId ? m.overview_project_required() : undefined
	});
</script>

<form
	method="post"
	action="/app/tokens?/create"
	class="grid max-w-md gap-5"
	novalidate
	oninput={submission.typed}
	use:enhance={submission.submit({
		validate,
		onSuccess: (data) => oncreated(data.token as TokenSecret)
	})}
>
	<FormField label={m.overview_field_name()} error={submission.errors.name}>
		{#snippet children(control)}
			<Input
				{...control}
				name="name"
				bind:value={name}
				placeholder={m.overview_token_name_placeholder()}
				maxlength={100}
				autocomplete="off"
				data-1p-ignore
				onblur={() => name && submission.set('name', nameProblem())}
				{@attach (node: HTMLElement) => {
					if (focus) node.focus();
				}}
			/>
		{/snippet}
	</FormField>
	{#if asksProject}
		<ProjectField
			bind:value={projectId}
			{projects}
			showTeams={page.data.showTeams}
			error={submission.errors.projectId}
		/>
	{:else}
		<input type="hidden" name="projectId" value={projects[0]?.id} />
	{/if}
	<FormError message={submission.message} />
	<div><SubmitButton pending={submission.pending}>{m.overview_create_token()}</SubmitButton></div>
</form>
