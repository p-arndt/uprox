<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import FormError from '#lib/components/form/form-error.svelte';
	import FormField from '#lib/components/form/form-field.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import { Input } from '#lib/components/ui/input/index.js';
	import { accountErrors, MIN_PASSWORD_LENGTH } from '#lib/features/auth/account-form.ts';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import PasswordField from './password-field.svelte';

	let {
		email,
		sent
	}: {
		/** decided by the invitation */
		email: string;
		/** action data of an earlier attempt */
		sent: { name?: string; field?: string; message?: string } | null;
	} = $props();

	const initial = untrack(() => sent);
	const submission = new FormState(initial);
	let name = $state(initial?.name ?? '');
	let password = $state('');
</script>

<form
	method="post"
	action="?/register"
	class="grid gap-5"
	novalidate
	oninput={submission.typed}
	use:enhance={submission.submit({ validate: () => ({ ...accountErrors({ name, password }) }) })}
>
	<FormField label={m.auth_email_label()}>
		{#snippet children(control)}
			<Input {...control} type="email" value={email} readonly autocomplete="username" />
		{/snippet}
	</FormField>
	<FormField label={m.auth_name_label()} error={submission.errors.name}>
		{#snippet children(control)}
			<Input
				{...control}
				name="name"
				autocomplete="name"
				bind:value={name}
				onblur={() => name && submission.set('name', accountErrors({ name }).name)}
			/>
		{/snippet}
	</FormField>
	<PasswordField
		bind:value={password}
		autocomplete="new-password"
		hint={m.auth_password_hint({ count: MIN_PASSWORD_LENGTH })}
		error={submission.errors.password}
		onblur={() => password && submission.set('password', accountErrors({ password }).password)}
	/>
	<FormError message={submission.message} />
	<div class="grid">
		<SubmitButton pending={submission.pending}>{m.auth_create_account_accept()}</SubmitButton>
	</div>
</form>
