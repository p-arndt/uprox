<script lang="ts">
	import { enhance } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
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
				title={m.tokens_new_for({ name: issued.name })}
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
				<AlertDialog.Title class="text-base font-semibold">
					{m.tokens_rotate_title({ name: token.name })}
				</AlertDialog.Title>
				<AlertDialog.Description class="text-sm">
					{m.tokens_rotate_description()}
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
					<AlertDialog.Cancel type="button">{m.tokens_cancel()}</AlertDialog.Cancel>
					<SubmitButton pending={form.pending} danger>{m.tokens_rotate_button()}</SubmitButton>
				</div>
			</form>
		</AlertDialog.Content>
	</AlertDialog.Root>
{/if}
