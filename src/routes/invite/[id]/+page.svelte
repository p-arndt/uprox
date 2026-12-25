<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import FormError from '#lib/components/form/form-error.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import AuthShell from '#lib/features/auth/components/auth-shell.svelte';
	import RegisterForm from '#lib/features/auth/components/register-form.svelte';
	import SsoSignIn from '#lib/features/auth/components/sso-sign-in.svelte';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';

	let { data, form } = $props();

	const accepting = new FormState(untrack(() => form));
</script>

<svelte:head><title>Invitation · uprox</title></svelte:head>

{#if !data.invitation}
	<AuthShell title="This invitation can't be used" description={data.problem ?? undefined} still>
		<div>
			<Button href={resolve('/login')} variant="outline" class="border-edge">Go to sign in</Button>
		</div>
	</AuthShell>
{:else}
	{const invitation = $derived(data.invitation)}
	{const matches = $derived(data.currentEmail?.toLowerCase() === invitation.email.toLowerCase())}
	<AuthShell title="Join uprox">
		{#snippet description()}
			<span class="break-all">{invitation.email}</span> was invited as {invitation.roleName}{invitation.scopeName
				? ` on ${invitation.scopeName}`
				: ''}.
		{/snippet}

		{#if matches}
			<form method="post" action="?/accept" class="grid gap-5" use:enhance={accepting.submit()}>
				<FormError message={accepting.message} />
				<div><SubmitButton pending={accepting.pending}>Accept invitation</SubmitButton></div>
			</form>
		{:else if data.currentEmail}
			<p>
				This invitation is for <span class="font-medium break-all">{invitation.email}</span>. You
				are signed in as <span class="font-medium break-all">{data.currentEmail}</span>.
			</p>
			<form method="post" action="/signout">
				<input type="hidden" name="redirectTo" value={data.path} />
				<Button type="submit">Sign out and continue</Button>
			</form>
		{:else}
			<FormError message={data.ssoError} />
			{#if data.providers?.oidc}
				<SsoSignIn
					label={data.ssoLabel ?? 'SSO'}
					divided={data.providers.email}
					primary={!data.providers.email}
				/>
			{/if}
			{#if data.providers?.email}
				<RegisterForm email={invitation.email} sent={form} />
			{/if}
			<p>
				<a
					href="{resolve('/login')}?redirectTo={encodeURIComponent(data.path ?? '')}"
					class="inline-flex min-h-6 items-center text-primary underline-offset-4 hover:underline"
				>
					I already have an account
				</a>
			</p>
		{/if}
	</AuthShell>
{/if}
