<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { enhance } from '$app/forms';
	import DisclosureSection from '#lib/components/form/disclosure-section.svelte';
	import EntityDialog from '#lib/components/form/entity-dialog.svelte';
	import FormError from '#lib/components/form/form-error.svelte';
	import FormField from '#lib/components/form/form-field.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import type { ParentLimits } from '#lib/features/limits/limit-text.ts';
	import type { LimitsEditorData } from '#lib/features/limits/limits-editor.server.ts';
	import LimitsEditor from '#lib/features/limits/limits-editor.svelte';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';
	import { NOTHING_SET } from '#lib/features/limits/limit-draft.ts';

	let {
		open = $bindable(),
		limits
	}: {
		open: boolean;
		/** null for someone who may not set limits */
		limits: { editor: LimitsEditorData; parent: ParentLimits } | null;
	} = $props();

	const form = new FormState();
	let name = $state('');
	let advanced = $state(false);
	let summary = $state(m.people_no_own_limits());

	const LIMIT_ERRORS = Object.keys(NOTHING_SET);
	const limitField = $derived(LIMIT_ERRORS.find((key) => form.errors[key]));

	$effect(() => {
		if (limitField) advanced = true;
	});

	function close() {
		open = false;
		name = '';
		advanced = false;
		form.reset();
	}
</script>

<EntityDialog {open} onClose={close} title={m.people_new_team()} class="sm:max-w-xl">
	<form
		method="post"
		action="?/create"
		class="grid min-w-0 gap-5"
		novalidate
		use:enhance={form.submit({
			validate: (data) => ({
				name: data.get('name')?.toString().trim() ? undefined : m.people_enter_name()
			})
		})}
	>
		<FormField label={m.people_name_label()} error={form.errors.name}>
			{#snippet children(control)}
				<Input
					{...control}
					name="name"
					bind:value={name}
					maxlength={100}
					autocomplete="off"
					onblur={() => name.trim() && form.set('name', undefined)}
				/>
			{/snippet}
		</FormField>
		{#if limits}
			<DisclosureSection title={m.people_limits_title()} {summary} bind:open={advanced}>
				<LimitsEditor
					embedded
					level="team"
					limits={NOTHING_SET}
					parents={[limits.parent]}
					{...limits.editor}
					bind:summary
					error={limitField ? { field: limitField, message: form.errors[limitField] } : null}
					onInvalid={() => (advanced = true)}
				/>
			</DisclosureSection>
		{/if}
		<FormError message={form.message} />
		<div class="flex flex-wrap justify-end gap-2">
			<Button variant="outline" class="border-edge" onclick={close}>{m.people_cancel()}</Button>
			<SubmitButton pending={form.pending}>{m.people_create_team()}</SubmitButton>
		</div>
	</form>
</EntityDialog>
