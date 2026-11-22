<script lang="ts">
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import FormError from '#lib/components/form/form-error.svelte';
	import SelectField from '#lib/components/form/select-field.svelte';

	// Picks an Org member who is not in the team yet. Only the team's admins see it.

	let {
		open = $bindable(false),
		candidates,
		message
	}: {
		open: boolean;
		candidates: { id: string; name: string; email: string }[];
		message?: string | null;
	} = $props();

	let userId = $state('');
	let role = $state('member');
	let pending = $state(false);

	const options = $derived(
		candidates.map((c) => ({ value: c.id, label: `${c.name} (${c.email})` }))
	);
	const roleOptions = [
		{ value: 'member', label: 'Member' },
		{ value: 'admin', label: 'Team admin' }
	];
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Add member</Dialog.Title>
			<Dialog.Description>
				Pick someone from this workspace. They join with the team role you choose.
			</Dialog.Description>
		</Dialog.Header>
		{#if candidates.length === 0}
			<p class="text-sm text-muted-foreground">
				Everyone in this workspace is already in the team. Invite someone new from Members first.
			</p>
		{:else}
			<form
				method="post"
				action="?/addMember"
				class="space-y-4"
				use:enhance={() => {
					pending = true;
					return async ({ result, update }) => {
						pending = false;
						await update({ reset: false });
						if (result.type === 'success') {
							open = false;
							userId = '';
							toast.success('Member added to the team');
						}
					};
				}}
			>
				<div class="space-y-2">
					<Label for="add-member-user">Person</Label>
					<SelectField id="add-member-user" name="userId" bind:value={userId} {options} />
				</div>
				<div class="space-y-2">
					<Label for="add-member-role">Team role</Label>
					<SelectField id="add-member-role" name="role" bind:value={role} options={roleOptions} />
				</div>
				<FormError {message} />
				<Dialog.Footer>
					<Button type="submit" disabled={pending || !userId}>
						{#if pending}<Spinner />{/if}
						Add to team
					</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
