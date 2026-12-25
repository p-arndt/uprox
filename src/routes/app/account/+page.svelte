<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { enhance } from '$app/forms';
	import FormError from '#lib/components/form/form-error.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import Section from '#lib/components/layout/section.svelte';
	import { accountErrors, MIN_PASSWORD_LENGTH } from '#lib/features/auth/account-form.ts';
	import PasswordField from '#lib/features/auth/components/password-field.svelte';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';

	let { data } = $props();

	const submission = new FormState();
	let current = $state('');
	let next = $state('');
</script>

<svelte:head><title>Account · uprox</title></svelte:head>

<PageShell>
	<PageHeader title="Account">
		{#snippet meta()}<span class="break-all">{data.user.email}</span>{/snippet}
	</PageHeader>

	<Section title="Password" split>
		{#if data.hasPassword}
			<form
				method="post"
				action="?/password"
				class="grid max-w-sm gap-5"
				novalidate
				oninput={submission.typed}
				use:enhance={submission.submit({
					validate: () => ({
						currentPassword: current ? undefined : 'Enter your current password',
						newPassword: accountErrors({ password: next }).password
					}),
					onSuccess: () => {
						current = '';
						next = '';
						toast('Password changed. Other browsers were signed out.');
					}
				})}
			>
				<PasswordField
					name="currentPassword"
					label="Current password"
					bind:value={current}
					autocomplete="current-password"
					error={submission.errors.currentPassword}
				/>
				<PasswordField
					name="newPassword"
					label="New password"
					bind:value={next}
					autocomplete="new-password"
					hint="At least {MIN_PASSWORD_LENGTH} characters"
					error={submission.errors.newPassword}
					onblur={() =>
						next && submission.set('newPassword', accountErrors({ password: next }).password)}
				/>
				<FormError message={submission.message} />
				<div class="grid">
					<SubmitButton pending={submission.pending}>Change password</SubmitButton>
				</div>
			</form>
		{:else}
			<p class="text-muted-foreground">
				You sign in with SSO, so there is no password to change here.
			</p>
		{/if}
	</Section>
</PageShell>
