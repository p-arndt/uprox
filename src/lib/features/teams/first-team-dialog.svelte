<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { toast } from 'svelte-sonner';
	import EntityDialog from '#lib/components/form/entity-dialog.svelte';
	import FormError from '#lib/components/form/form-error.svelte';
	import FormField from '#lib/components/form/form-field.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';

	// Creates the second team. The first one has existed unseen as "Default", so this is
	// also the moment to give it a real name.
	let {
		open = $bindable(),
		currentTeam
	}: {
		open: boolean;
		/** the only team there is */
		currentTeam: { id: string; name: string };
	} = $props();

	const form = new FormState();
	let currentName = $derived(currentTeam.name);
	let newName = $state('');

	const required = (value: FormDataEntryValue | null) =>
		value?.toString().trim() ? undefined : m.people_enter_name();

	function close() {
		open = false;
		currentName = currentTeam.name;
		newName = '';
		form.reset();
	}

	async function done(data: Record<string, unknown>) {
		close();
		await goto(resolve('/app/teams'), { refreshAll: true });
		toast(m.people_team_created({ name: String(data.name) }));
	}
</script>

<EntityDialog
	{open}
	onClose={close}
	title={m.people_add_team_title()}
	description={m.people_first_team_description({ name: currentTeam.name })}
>
	<form
		method="post"
		action="{resolve('/app/teams')}?/group"
		class="grid gap-5"
		novalidate
		use:enhance={form.submit({
			validate: (data) => ({
				currentName: required(data.get('currentName')),
				newName: required(data.get('newName'))
			}),
			onSuccess: done
		})}
	>
		<input type="hidden" name="teamId" value={currentTeam.id} />
		<FormField label={m.people_current_team_name()} error={form.errors.currentName}>
			{#snippet children(control)}
				<Input
					{...control}
					name="currentName"
					bind:value={currentName}
					maxlength={100}
					autocomplete="off"
					onblur={() => currentName.trim() && form.set('currentName', undefined)}
				/>
			{/snippet}
		</FormField>
		<FormField label={m.people_new_team_name()} error={form.errors.newName}>
			{#snippet children(control)}
				<Input
					{...control}
					name="newName"
					bind:value={newName}
					maxlength={100}
					autocomplete="off"
					onblur={() => newName.trim() && form.set('newName', undefined)}
				/>
			{/snippet}
		</FormField>
		<FormError message={form.message} />
		<div class="flex flex-wrap justify-end gap-2">
			<Button variant="outline" class="border-edge" onclick={close}>{m.people_cancel()}</Button>
			<SubmitButton pending={form.pending}>{m.people_create_team()}</SubmitButton>
		</div>
	</form>
</EntityDialog>
