<script lang="ts">
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import CopyField from '#lib/components/data/copy-field.svelte';
	import EntityDialog from '#lib/components/form/entity-dialog.svelte';
	import FormError from '#lib/components/form/form-error.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';

	let {
		open,
		onClose,
		name,
		email
	}: { open: boolean; onClose: () => void; name: string; email: string } = $props();

	const submission = new FormState();
	let link = $state<string | null>(null);

	function close() {
		onClose();
		link = null;
		submission.reset();
	}

	function created(data: Record<string, unknown>) {
		if (data.emailed) {
			toast(`Password link sent to ${email}`);
			close();
		} else {
			link = String(data.url);
		}
	}
</script>

<EntityDialog
	{open}
	onClose={close}
	title={link ? 'Password link created' : 'Create password link'}
>
	{#if link}
		<p>
			No email was sent. Share this link with <span class="break-all">{email}</span>. It works for
			one hour.
		</p>
		<CopyField label="Password link" value={link} />
		<div class="flex justify-end"><Button onclick={close}>Done</Button></div>
	{:else}
		<p>
			Creates a link with which {name} can set a new password. It works once, for one hour, and signs
			them out everywhere.
		</p>
		<form
			method="post"
			action="?/passwordLink"
			class="grid gap-5"
			use:enhance={submission.submit({ onSuccess: created })}
		>
			<FormError message={submission.message} />
			<div class="flex flex-wrap justify-end gap-2">
				<Button variant="outline" onclick={close}>Cancel</Button>
				<SubmitButton pending={submission.pending}>Create link</SubmitButton>
			</div>
		</form>
	{/if}
</EntityDialog>
