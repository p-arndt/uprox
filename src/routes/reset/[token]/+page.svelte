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
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';

	let { data, form } = $props();

	const submission = new FormState(untrack(() => (form && 'saved' in form ? null : form)));
	let password = $state('');

	const validate = () => accountErrors({ password });
</script>

<svelte:head><title>Set a new password · uprox</title></svelte:head>

{#if form && 'saved' in form}
	<AuthShell title="Password saved" description="Sign in with your new password.">
		<div><Button href={resolve('/login')}>Go to sign in</Button></div>
	</AuthShell>
{:else if data.email}
	<AuthShell title="Set a new password">
		{#snippet description()}
			For <span class="break-all">{data.email}</span>.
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
				hint="At least {MIN_PASSWORD_LENGTH} characters"
				error={submission.errors.password}
				onblur={() => password && submission.set('password', accountErrors({ password }).password)}
			/>
			<FormError message={submission.message} />
			<div class="grid">
				<SubmitButton pending={submission.pending}>Save password</SubmitButton>
			</div>
		</form>
	</AuthShell>
{:else}
	<AuthShell
		title="This link can't be used"
		description="It has expired or was already used. Ask for a new one."
		still
	>
		<div>
			<Button href={resolve('/login')} variant="outline" class="border-edge">Go to sign in</Button>
		</div>
	</AuthShell>
{/if}
