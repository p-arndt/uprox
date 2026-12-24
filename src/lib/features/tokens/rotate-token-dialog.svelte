<script lang="ts">
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import FormError from '#lib/components/form/form-error.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import type { ConnectOptions } from '#lib/features/connect/connect-options.server.ts';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';
	import { SECRET_DIALOG } from './dialog-frame';
	import { SecretGuard } from './secret-guard.svelte';
	import TokenCreated from './token-created.svelte';
	import type { TokenSecret } from './token-form';
	import type { TokenRow } from './tokens';

	// ConfirmDialog hands no result to its caller, and the new secret is the result.
	let {
		token,
		connect,
		onclose
	}: {
		token: TokenRow;
		connect: Promise<ConnectOptions> | ConnectOptions;
		onclose: () => void;
	} = $props();

	const form = new FormState();
	const guard = new SecretGuard();
	let issued = $state.raw<TokenSecret | null>(null);

	async function onSuccess(data: Record<string, unknown>) {
		issued = data.token as TokenSecret;
		guard.hold(token.recopyable);
		await refreshAll();
	}
</script>

{#if issued}
	<Dialog.Root open onOpenChange={(value) => !value && onclose()}>
		<Dialog.Content
			class={SECRET_DIALOG}
			showCloseButton={!guard.holding}
			onEscapeKeydown={guard.block}
			onInteractOutside={guard.block}
		>
			<TokenCreated
				token={issued}
				title="New token for {issued.name}"
				recopyable={token.recopyable}
				{connect}
				reminders={guard.reminders}
				oncopied={guard.release}
				ondone={onclose}
			/>
		</Dialog.Content>
	</Dialog.Root>
{:else}
	<AlertDialog.Root open onOpenChange={(value) => !value && !form.pending && onclose()}>
		<AlertDialog.Content class="gap-5 rounded-xl">
			<AlertDialog.Header class="place-items-start text-left">
				<AlertDialog.Title class="text-base font-semibold">Rotate {token.name}?</AlertDialog.Title>
				<AlertDialog.Description class="text-sm">
					The current token stops working within 30 seconds. Apps that use it need the new one.
					Limits and history stay.
				</AlertDialog.Description>
			</AlertDialog.Header>
			<form
				method="post"
				action="/app/tokens?/rotate"
				class="grid gap-5"
				use:enhance={form.submit({ onSuccess })}
			>
				<input type="hidden" name="id" value={token.id} />
				<FormError message={form.message} />
				<div class="flex flex-wrap justify-end gap-2">
					<AlertDialog.Cancel type="button">Cancel</AlertDialog.Cancel>
					<SubmitButton pending={form.pending} danger>Rotate token</SubmitButton>
				</div>
			</form>
		</AlertDialog.Content>
	</AlertDialog.Root>
{/if}
