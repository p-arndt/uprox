<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import FormError from '#lib/components/form/form-error.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import AuthShell from '#lib/features/auth/components/auth-shell.svelte';
	import PasswordField from '#lib/features/auth/components/password-field.svelte';
	import { accountErrors, MIN_PASSWORD_LENGTH } from '#lib/features/auth/account-form.ts';
	import { aroundSlot, SLOT } from '#lib/i18n.ts';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	let { data, form } = $props();

	const submission = new FormState(untrack(() => (form && 'saved' in form ? null : form)));
	let password = $state('');

	const validate = () => accountErrors({ password });
</script>

<svelte:head><title>{m.auth_reset_document_title()}</title></svelte:head>

{#if form && 'saved' in form}
	<AuthShell title={m.auth_reset_saved_title()} description={m.auth_reset_saved_description()}>
		<div><Button href={resolve('/login')}>{m.auth_go_to_sign_in()}</Button></div>
	</AuthShell>
{:else if data.email}
	<AuthShell title={m.auth_reset_title()}>
		{#snippet description()}
			{@const [before, after] = aroundSlot(m.auth_reset_for({ email: SLOT }))}
			{before}<span class="break-all">{data.email}</span>{after}
		{/snippet}
		<form
			method="post"
			class="grid gap-5"
			novalidate
			oninput={submission.typed}
			use:enhance={submission.submit({ validate })}
		>
			<PasswordField
				bind:value={password}
				autocomplete="new-password"
				hint={m.auth_password_hint({ count: MIN_PASSWORD_LENGTH })}
				error={submission.errors.password}
				onblur={() => password && submission.set('password', accountErrors({ password }).password)}
			/>
			<FormError message={submission.message} />
			<div class="grid">
				<SubmitButton pending={submission.pending}>{m.auth_reset_save()}</SubmitButton>
			</div>
		</form>
	</AuthShell>
{:else}
	<AuthShell
		title={m.auth_reset_unusable_title()}
		description={m.auth_reset_unusable_description()}
		still
	>
		<div>
			<Button href={resolve('/login')} variant="outline" class="border-edge">
				{m.auth_go_to_sign_in()}
			</Button>
		</div>
	</AuthShell>
{/if}
