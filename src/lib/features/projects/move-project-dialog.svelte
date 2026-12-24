<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import FormError from '$lib/components/form/form-error.svelte';
	import FormField from '$lib/components/form/form-field.svelte';
	import SelectField from '$lib/components/form/select-field.svelte';
	import SubmitButton from '$lib/components/form/submit-button.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { FormState } from '$lib/features/shell/form-state.svelte';
	import { FORM_DIALOG } from '$lib/features/tokens/dialog-frame';

	let {
		project,
		teams,
		onclose
	}: {
		project: { id: string; name: string; teamName: string };
		/** possible targets, without the current team */
		teams: { id: string; name: string }[];
		onclose: () => void;
	} = $props();

	const form = new FormState();
	let teamId = $state('');
	const target = $derived(teams.find((t) => t.id === teamId));

	async function onSuccess() {
		await invalidateAll();
		onclose();
	}
</script>

<Dialog.Root open onOpenChange={(value) => !value && onclose()}>
	<Dialog.Content class={FORM_DIALOG}>
		<Dialog.Title class="pr-8 text-base leading-6 font-semibold"
			>Move {project.name} to…</Dialog.Title
		>
		<form
			method="post"
			action="/app/projects?/move"
			class="grid min-w-0 gap-5"
			novalidate
			use:enhance={form.submit({
				validate: () => ({ teamId: teamId ? undefined : 'Choose a team' }),
				onSuccess
			})}
		>
			<input type="hidden" name="id" value={project.id} />
			<FormField label="Team" error={form.errors.teamId}>
				{#snippet children(control)}
					<SelectField
						{...control}
						name="teamId"
						bind:value={teamId}
						options={teams.map((t) => ({ value: t.id, label: t.name }))}
						placeholder="Choose a team"
					/>
				{/snippet}
			</FormField>
			{#if target}
				<p role="status">
					The limits of {target.name} replace those of {project.teamName}. People with a role on
					{project.teamName} lose access, people with a role on {target.name} gain it.
				</p>
			{/if}
			<FormError message={form.message} />
			<div class="flex flex-wrap justify-end gap-2">
				<Button variant="outline" class="border-edge" onclick={onclose}>Cancel</Button>
				<SubmitButton pending={form.pending}>Move project</SubmitButton>
			</div>
		</form>
	</Dialog.Content>
</Dialog.Root>
