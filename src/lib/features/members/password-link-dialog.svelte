<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { aroundSlot, SLOT } from '#lib/i18n.ts';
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
	const [introBefore, introAfter] = $derived(
		aroundSlot(m.people_password_link_intro_sent({ email: SLOT }))
	);

	function close() {
		onClose();
		link = null;
		submission.reset();
	}

	function created(data: Record<string, unknown>) {
		if (data.emailed) {
			toast(m.people_password_link_sent({ email }));
			close();
		} else {
			link = String(data.url);
		}
	}
</script>

<EntityDialog
	{open}
	onClose={close}
	title={link ? m.people_password_link_created() : m.people_password_link_title()}
>
	{#if link}
		<p>{introBefore}<span class="break-all">{email}</span>{introAfter}</p>
		<CopyField label={m.people_password_link_label()} value={link} />
		<div class="flex justify-end"><Button onclick={close}>{m.people_done()}</Button></div>
	{:else}
		<p>{m.people_password_link_intro({ name })}</p>
		<form
			method="post"
			action="?/passwordLink"
			class="grid gap-5"
			use:enhance={submission.submit({ onSuccess: created })}
		>
			<FormError message={submission.message} />
			<div class="flex flex-wrap justify-end gap-2">
				<Button variant="outline" onclick={close}>{m.people_cancel()}</Button>
				<SubmitButton pending={submission.pending}>{m.people_create_link()}</SubmitButton>
			</div>
		</form>
	{/if}
</EntityDialog>
