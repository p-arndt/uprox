<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import SkeletonLines from '#lib/components/data/skeleton-lines.svelte';
	import FormError from '#lib/components/form/form-error.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import type { ConnectOptions } from '#lib/features/connect/connect-options.server.ts';
	import ConnectSnippets from '#lib/features/connect/connect-snippets.svelte';
	import { settled } from '#lib/features/connect/settled.svelte.ts';
	import FirstRequest from '#lib/features/requests/first-request.svelte';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';
	import type { TokenSecret } from '#lib/features/tokens/token-form.ts';

	// The third step after a reload, when the secret is no longer in the browser.
	let {
		token,
		connect,
		onrotated
	}: {
		token: { id: string; name: string };
		connect: Promise<ConnectOptions> | ConnectOptions;
		onrotated: (token: TokenSecret) => void;
	} = $props();

	const options = settled(() => connect);
	const submission = new FormState();
</script>

<div class="grid min-w-0 gap-6">
	{#if options.current}
		<ConnectSnippets
			baseUrl={page.data.gatewayUrl}
			models={options.current.models}
			aliases={options.current.aliases}
			defaultModel={options.current.defaultModel}
			hasConnection={options.current.hasConnection}
		/>
	{:else}
		<div class="min-h-96"><SkeletonLines lines={6} /></div>
	{/if}
	<form
		method="post"
		action="/app/tokens?/rotate"
		class="grid gap-3"
		use:enhance={submission.submit({
			onSuccess: (data) => onrotated(data.token as TokenSecret)
		})}
	>
		<input type="hidden" name="id" value={token.id} />
		<div class="flex flex-wrap items-center gap-x-4 gap-y-2 [&_button]:border-edge">
			<p>{m.overview_lost_token()}</p>
			<SubmitButton variant="outline" pending={submission.pending}>
				{m.overview_rotate({ name: token.name })}
			</SubmitButton>
		</div>
		<FormError message={submission.message} />
	</form>
	<div class="border-t pt-5"><FirstRequest tokenId={token.id} /></div>
</div>
