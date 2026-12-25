<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import FormError from '#lib/components/form/form-error.svelte';
	import FormField from '#lib/components/form/form-field.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import { Input } from '#lib/components/ui/input/index.js';
	import AuthShell from '#lib/features/auth/components/auth-shell.svelte';
	import PasswordField from '#lib/features/auth/components/password-field.svelte';
	import SsoSignIn from '#lib/features/auth/components/sso-sign-in.svelte';
	import {
		accountErrors,
		MIN_PASSWORD_LENGTH,
		type AccountField
	} from '#lib/features/auth/account-form.ts';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	let { data, form } = $props();

	const sent = untrack(() => form);
	const submission = new FormState(sent);
	const values = $state({
		name: sent && 'name' in sent ? String(sent.name) : '',
		email: sent && 'email' in sent ? String(sent.email) : '',
		password: ''
	});
	const enabled = $derived(data.providers.email || data.providers.oidc);

	// Leaving an untouched field is not a mistake yet.
	function check(field: AccountField) {
		if (values[field]) submission.set(field, accountErrors({ [field]: values[field] })[field]);
	}
</script>

<svelte:head><title>{m.auth_setup_document_title()}</title></svelte:head>

{#if !enabled}
	<AuthShell
		title={m.auth_setup_no_method_title()}
		description={m.auth_setup_no_method_description()}
		still
	>
		{null}
	</AuthShell>
{:else}
	<AuthShell
		title={m.auth_setup_title()}
		description={data.providers.oidc
			? m.auth_setup_description_sso()
			: m.auth_setup_description_email()}
	>
		{#if !submission.message}<FormError message={data.ssoError} />{/if}

		{#if data.providers.oidc}
			<SsoSignIn
				label={data.ssoLabel}
				divided={data.providers.email}
				primary={!data.providers.email}
			/>
		{/if}

		{#if data.providers.email}
			<form
				method="post"
				action="?/signUp"
				class="grid gap-5"
				novalidate
				oninput={submission.typed}
				use:enhance={submission.submit({ validate: () => ({ ...accountErrors(values) }) })}
			>
				<FormField label={m.auth_name_label()} error={submission.errors.name}>
					{#snippet children(control)}
						<Input
							{...control}
							name="name"
							autocomplete="name"
							bind:value={values.name}
							onblur={() => check('name')}
						/>
					{/snippet}
				</FormField>
				<FormField label={m.auth_email_label()} error={submission.errors.email}>
					{#snippet children(control)}
						<Input
							{...control}
							name="email"
							type="email"
							autocomplete="email"
							bind:value={values.email}
							onblur={() => check('email')}
						/>
					{/snippet}
				</FormField>
				<PasswordField
					bind:value={values.password}
					autocomplete="new-password"
					hint={m.auth_password_hint({ count: MIN_PASSWORD_LENGTH })}
					error={submission.errors.password}
					onblur={() => check('password')}
				/>
				<FormError message={submission.message} />
				<div class="grid">
					<SubmitButton pending={submission.pending}>{m.auth_setup_create_owner()}</SubmitButton>
				</div>
			</form>
		{/if}
	</AuthShell>
{/if}
