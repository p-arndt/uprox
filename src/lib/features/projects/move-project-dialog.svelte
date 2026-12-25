<script lang="ts">
	import { enhance } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import { refreshAll } from '$app/navigation';
	import FormError from '#lib/components/form/form-error.svelte';
	import FormField from '#lib/components/form/form-field.svelte';
	import SelectField from '#lib/components/form/select-field.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';
	import { FORM_DIALOG } from '#lib/features/tokens/dialog-frame.ts';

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
		await refreshAll();
		onclose();
	}
</script>

<Dialog.Root open onOpenChange={(value) => !value && onclose()}>
	<Dialog.Content class={FORM_DIALOG}>
		<Dialog.Title class="pr-8 text-base leading-6 font-semibold">
			{m.projects_move_title({ name: project.name })}
		</Dialog.Title>
		<form
			method="post"
			action="/app/projects?/move"
			class="grid min-w-0 gap-5"
			novalidate
			use:enhance={form.submit({
				validate: () => ({ teamId: teamId ? undefined : m.projects_choose_team() }),
				onSuccess
			})}
		>
			<input type="hidden" name="id" value={project.id} />
			<FormField label={m.projects_label_team()} error={form.errors.teamId}>
				{#snippet children(control)}
					<SelectField
						{...control}
						name="teamId"
						bind:value={teamId}
						options={teams.map((t) => ({ value: t.id, label: t.name }))}
						placeholder={m.projects_choose_team()}
					/>
				{/snippet}
			</FormField>
			{#if target}
				<p role="status">
					{m.projects_move_hint({ from: project.teamName, to: target.name })}
				</p>
			{/if}
			<FormError message={form.message} />
			<div class="flex flex-wrap justify-end gap-2">
				<Button variant="outline" class="border-edge" onclick={onclose}>{m.tokens_cancel()}</Button>
				<SubmitButton pending={form.pending}>{m.projects_move_action()}</SubmitButton>
			</div>
		</form>
	</Dialog.Content>
</Dialog.Root>
