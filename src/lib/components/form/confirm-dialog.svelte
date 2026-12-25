<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import type { Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import FormError from './form-error.svelte';
	import FormField from './form-field.svelte';
	import SubmitButton from './submit-button.svelte';

	let {
		open = $bindable(false),
		title,
		description,
		actionLabel,
		action,
		confirmName,
		danger = true,
		fields,
		onDone
	}: {
		open?: boolean;
		/** names the object: "Delete token ci-indexer?" */
		title: string;
		/** what stops working, and whether it can be undone */
		description: string;
		/** the verb of the title: "Delete token" */
		actionLabel: string;
		/** form action to post to, e.g. '?/delete' */
		action: string;
		/** the user has to type this first; for things that break running clients */
		confirmName?: string;
		danger?: boolean;
		/** hidden inputs, e.g. the row id */
		fields?: Snippet;
		onDone?: () => void;
	} = $props();

	let pending = $state(false);
	let typed = $state('');
	let nameInput = $state<HTMLInputElement | null>(null);
	let error = $state<string | null>(null);
	const ready = $derived(!confirmName || typed.trim() === confirmName);

	function reset() {
		typed = '';
		error = null;
	}
</script>

<AlertDialog.Root bind:open onOpenChange={(value) => value && reset()}>
	<AlertDialog.Content
		class="gap-5 rounded-xl"
		onOpenAutoFocus={(event) => {
			if (!nameInput) return;
			event.preventDefault();
			nameInput.focus();
		}}
	>
		<AlertDialog.Header class="place-items-start text-left">
			<AlertDialog.Title class="text-base font-semibold">{title}</AlertDialog.Title>
			<AlertDialog.Description class="text-sm">{description}</AlertDialog.Description>
		</AlertDialog.Header>
		<form
			method="post"
			{action}
			class="grid gap-5"
			use:enhance={({ cancel }) => {
				if (pending || !ready) return cancel();
				pending = true;
				error = null;
				return async ({ result, update }) => {
					// The dialog stays open on failure, next to the reason.
					if (result.type === 'failure') {
						const message = result.data?.message;
						error = typeof message === 'string' ? message : m.components_did_not_work();
					} else if (result.type === 'error') {
						error = m.components_server_no_answer();
					} else {
						await update({ navigate: false });
						open = false;
						onDone?.();
					}
					pending = false;
				};
			}}
		>
			{@render fields?.()}
			{#if confirmName}
				<FormField label={m.confirm_dialog_type_to_confirm({ name: confirmName })}>
					{#snippet children(control)}
						<Input
							{...control}
							bind:value={typed}
							bind:ref={nameInput}
							autocomplete="off"
							spellcheck={false}
							class="font-mono"
						/>
					{/snippet}
				</FormField>
			{/if}
			<FormError message={error} />
			<div class="flex flex-wrap justify-end gap-2">
				<AlertDialog.Cancel type="button">{m.components_cancel()}</AlertDialog.Cancel>
				<SubmitButton {pending} {danger} disabled={!ready}>{actionLabel}</SubmitButton>
			</div>
		</form>
	</AlertDialog.Content>
</AlertDialog.Root>
