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
	import { aroundSlot, SLOT } from '#lib/i18n.ts';
	import { m } from '#lib/paraglide/messages.js';

	let { data, form } = $props();

	const accepting = new FormState(untrack(() => form));
</script>

<svelte:head><title>{m.auth_invite_document_title()}</title></svelte:head>

{#if !data.invitation}
	<AuthShell title={m.auth_invite_unusable_title()} description={data.problem ?? undefined} still>
		<div>
			<Button href={resolve('/login')} variant="outline" class="border-edge">
				{m.auth_go_to_sign_in()}
			</Button>
		</div>
	</AuthShell>
{:else}
	{const invitation = $derived(data.invitation)}
	{const matches = $derived(data.currentEmail?.toLowerCase() === invitation.email.toLowerCase())}
	<AuthShell title={m.auth_invite_title()}>
		{#snippet description()}
			{@const [before, after] = aroundSlot(
				invitation.scopeName
					? m.auth_invite_intro_scope({
							email: SLOT,
							role: invitation.roleName,
							scope: invitation.scopeName
						})
					: m.auth_invite_intro({ email: SLOT, role: invitation.roleName })
			)}
			{before}<span class="break-all">{invitation.email}</span>{after}
		{/snippet}

		{#if matches}
			<form method="post" action="?/accept" class="grid gap-5" use:enhance={accepting.submit()}>
				<FormError message={accepting.message} />
				<div><SubmitButton pending={accepting.pending}>{m.auth_invite_accept()}</SubmitButton></div>
			</form>
		{:else if data.currentEmail}
			{@const [forBefore, forAfter] = aroundSlot(m.auth_invite_for({ email: SLOT }))}
			{@const [inBefore, inAfter] = aroundSlot(m.auth_invite_signed_in_as({ email: SLOT }))}
			<p>
				{forBefore}<span class="font-medium break-all">{invitation.email}</span>{forAfter}
				{inBefore}<span class="font-medium break-all">{data.currentEmail}</span>{inAfter}
			</p>
			<form method="post" action="/signout">
				<input type="hidden" name="redirectTo" value={data.path} />
				<Button type="submit">{m.auth_sign_out_continue()}</Button>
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
					{m.auth_invite_have_account()}
				</a>
			</p>
		{/if}
	</AuthShell>
{/if}
