<script lang="ts">
	import { enhance } from '$app/forms';
	import FormError from '#lib/components/form/form-error.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	// Posts to the page's `?/oidc` action.
	let {
		label,
		redirectTo,
		divided = false,
		primary = false
	}: {
		/** the provider's display name */
		label: string;
		redirectTo?: string;
		/** a form with a password follows */
		divided?: boolean;
		primary?: boolean;
	} = $props();

	const submission = new FormState();
</script>

<form method="post" action="?/oidc" class="grid gap-3" use:enhance={submission.submit()}>
	{#if redirectTo}<input type="hidden" name="redirectTo" value={redirectTo} />{/if}
	<div class="grid {primary ? '' : '[&_button]:border-edge'}">
		<SubmitButton variant={primary ? 'default' : 'outline'} pending={submission.pending}>
			{m.auth_sso_continue({ label })}
		</SubmitButton>
	</div>
	<FormError message={submission.message} />
</form>

{#if divided}
	<div class="flex items-center gap-3 text-muted-foreground">
		<span class="h-px flex-1 bg-border"></span>
		{m.auth_or()}
		<span class="h-px flex-1 bg-border"></span>
	</div>
{/if}
