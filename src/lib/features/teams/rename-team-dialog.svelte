<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import EntityDialog from '#lib/components/form/entity-dialog.svelte';
	import FormError from '#lib/components/form/form-error.svelte';
	import FormField from '#lib/components/form/form-field.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';

	let { open = $bindable(), name }: { open: boolean; name: string } = $props();

	const form = new FormState();
	// starts over with the current name whenever that changes
	let draft = $derived(name);

	function close() {
		open = false;
		draft = name;
		form.reset();
	}
</script>

<EntityDialog {open} onClose={close} title={m.people_rename_title({ name })}>
	<form
		method="post"
		action="?/rename"
		class="grid gap-5"
		novalidate
		use:enhance={form.submit({
			validate: (data) => ({
				name: data.get('name')?.toString().trim() ? undefined : m.people_enter_name()
			}),
			onSuccess: async () => {
				await refreshAll();
				close();
			}
		})}
	>
		<FormField label={m.people_name_label()} error={form.errors.name}>
			{#snippet children(control)}
				<Input
					{...control}
					name="name"
					bind:value={draft}
					maxlength={100}
					autocomplete="off"
					onblur={() => draft.trim() && form.set('name', undefined)}
				/>
			{/snippet}
		</FormField>
		<FormError message={form.message} />
		<div class="flex flex-wrap justify-end gap-2">
			<Button variant="outline" class="border-edge" onclick={close}>{m.people_cancel()}</Button>
			<SubmitButton pending={form.pending}>{m.people_rename_action()}</SubmitButton>
		</div>
	</form>
</EntityDialog>
