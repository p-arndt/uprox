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
	import { m } from '#lib/paraglide/messages.js';

	let { data } = $props();

	const submission = new FormState();
	let current = $state('');
	let next = $state('');
</script>

<svelte:head><title>{m.auth_account_document_title()}</title></svelte:head>

<PageShell>
	<PageHeader title={m.auth_account_title()}>
		{#snippet meta()}<span class="break-all">{data.user.email}</span>{/snippet}
	</PageHeader>

	<Section title={m.auth_account_password_section()} split>
		{#if data.hasPassword}
			<form
				method="post"
				action="?/password"
				class="grid max-w-sm gap-5"
				novalidate
				oninput={submission.typed}
				use:enhance={submission.submit({
					validate: () => ({
						currentPassword: current ? undefined : m.auth_current_password_required(),
						newPassword: accountErrors({ password: next }).password
					}),
					onSuccess: () => {
						current = '';
						next = '';
						toast(m.auth_account_password_changed());
					}
				})}
			>
				<PasswordField
					name="currentPassword"
					label={m.auth_current_password_label()}
					toggle={{ show: m.auth_show_current_password(), hide: m.auth_hide_current_password() }}
					bind:value={current}
					autocomplete="current-password"
					error={submission.errors.currentPassword}
				/>
				<PasswordField
					name="newPassword"
					label={m.auth_new_password_label()}
					toggle={{ show: m.auth_show_new_password(), hide: m.auth_hide_new_password() }}
					bind:value={next}
					autocomplete="new-password"
					hint={m.auth_password_hint({ count: MIN_PASSWORD_LENGTH })}
					error={submission.errors.newPassword}
					onblur={() =>
						next && submission.set('newPassword', accountErrors({ password: next }).password)}
				/>
				<FormError message={submission.message} />
				<div class="grid">
					<SubmitButton pending={submission.pending}>
						{m.auth_account_change_password()}
					</SubmitButton>
				</div>
			</form>
		{:else}
			<p class="text-muted-foreground">
				{m.auth_account_sso_only()}
			</p>
		{/if}
	</Section>
</PageShell>
