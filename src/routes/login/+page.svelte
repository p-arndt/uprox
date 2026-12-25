<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import FormError from '#lib/components/form/form-error.svelte';
	import FormField from '#lib/components/form/form-field.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import { Input } from '#lib/components/ui/input/index.js';
	import AuthShell from '#lib/features/auth/components/auth-shell.svelte';
	import PasswordField from '#lib/features/auth/components/password-field.svelte';
	import SsoSignIn from '#lib/features/auth/components/sso-sign-in.svelte';
	import { accountErrors } from '#lib/features/auth/account-form.ts';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	let { data, form } = $props();

	const sent = untrack(() => form);
	const submission = new FormState(sent);
	let email = $state(sent && 'email' in sent ? String(sent.email) : '');
	let password = $state('');

	const validate = () => ({
		...accountErrors({ email }),
		password: password ? undefined : m.auth_password_required()
	});
</script>

<svelte:head><title>{m.auth_sign_in_document_title()}</title></svelte:head>

<AuthShell title={m.auth_sign_in_title()}>
	{#if !submission.message}<FormError message={data.ssoError} />{/if}

	{#if data.providers.oidc}
		<SsoSignIn
			label={data.ssoLabel}
			redirectTo={data.redirectTo}
			divided={data.providers.email}
			primary={!data.providers.email}
		/>
	{/if}

	{#if data.providers.email}
		<form
			method="post"
			action="?/signIn"
			class="grid gap-5"
			novalidate
			oninput={submission.typed}
			use:enhance={submission.submit({ validate })}
		>
			<input type="hidden" name="redirectTo" value={data.redirectTo} />
			<FormField label={m.auth_email_label()} error={submission.errors.email}>
				{#snippet children(control)}
					<Input
						{...control}
						name="email"
						type="email"
						autocomplete="username"
						bind:value={email}
						onblur={() => email && submission.set('email', accountErrors({ email }).email)}
					/>
				{/snippet}
			</FormField>
			<PasswordField
				bind:value={password}
				autocomplete="current-password"
				error={submission.errors.password}
			/>
			<FormError message={submission.message} />
			<div class="grid">
				<SubmitButton pending={submission.pending}>{m.auth_sign_in()}</SubmitButton>
			</div>
		</form>
		{#if data.mailReset}
			<p>
				<a
					href={resolve('/forgot')}
					class="inline-flex min-h-6 items-center text-primary underline-offset-4 hover:underline"
				>
					{m.auth_forgot_link()}
				</a>
			</p>
		{:else}
			<p class="text-muted-foreground">{m.auth_forgot_ask_admin()}</p>
		{/if}
	{:else if !data.providers.oidc}
		<p>{m.auth_no_method()}</p>
	{/if}
</AuthShell>
