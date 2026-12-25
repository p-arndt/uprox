<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import FormError from '#lib/components/form/form-error.svelte';
	import FormField from '#lib/components/form/form-field.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import { Input } from '#lib/components/ui/input/index.js';
	import AuthShell from '#lib/features/auth/components/auth-shell.svelte';
	import { accountErrors } from '#lib/features/auth/account-form.ts';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	let { data, form } = $props();

	const submission = new FormState(untrack(() => form));
	let email = $state('');

	const validate = () => accountErrors({ email });
</script>

<svelte:head><title>{m.auth_forgot_document_title()}</title></svelte:head>

<AuthShell title={m.auth_forgot_title()}>
	{#if !data.available}
		<p class="text-muted-foreground">{m.auth_forgot_no_reset()}</p>
	{:else if form?.sent}
		<p role="status" class="text-muted-foreground">
			{m.auth_forgot_sent()}
		</p>
	{:else}
		<form
			method="post"
			class="grid gap-5"
			novalidate
			oninput={submission.typed}
			use:enhance={submission.submit({ validate })}
		>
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
			<FormError message={submission.message} />
			<div class="grid">
				<SubmitButton pending={submission.pending}>{m.auth_send_link()}</SubmitButton>
			</div>
		</form>
	{/if}
	<p>
		<a
			href={resolve('/login')}
			class="inline-flex min-h-6 items-center text-primary underline-offset-4 hover:underline"
		>
			{m.auth_go_to_sign_in()}
		</a>
	</p>
</AuthShell>
