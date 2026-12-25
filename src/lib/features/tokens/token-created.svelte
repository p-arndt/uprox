<script lang="ts">
	import { onMount } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { page } from '$app/state';
	import SkeletonLines from '#lib/components/data/skeleton-lines.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import type { ConnectOptions } from '#lib/features/connect/connect-options.server.ts';
	import ConnectSnippets from '#lib/features/connect/connect-snippets.svelte';
	import CopyTextButton from '#lib/features/connect/copy-text-button.svelte';
	import { settled } from '#lib/features/connect/settled.svelte.ts';
	import FirstRequest from '#lib/features/requests/first-request.svelte';
	import type { TokenSecret } from './token-form';

	// The one moment the secret exists in the browser. It lives in this component's props and
	// nowhere else: not in the address, storage, a toast or the page data.
	let {
		token,
		title,
		recopyable,
		connect,
		inline = false,
		reminders = 0,
		oncopied,
		ondone
	}: {
		token: TokenSecret;
		title: string;
		recopyable: boolean;
		connect: Promise<ConnectOptions> | ConnectOptions;
		/** outside a dialog, where the page brings its own way on */
		inline?: boolean;
		/** goes up each time someone tries to leave without the token */
		reminders?: number;
		oncopied?: () => void;
		ondone?: () => void;
	} = $props();

	const options = settled(() => connect);
	const uid = $props.id();
	let secret = $state<HTMLElement | null>(null);
	let copyButton = $state<HTMLElement | null>(null);

	const advice = $derived(recopyable ? m.tokens_advice_show_again() : m.tokens_advice_copy_now());

	function selectSecret() {
		if (!secret) return;
		const range = document.createRange();
		range.selectNodeContents(secret);
		const selection = getSelection();
		selection?.removeAllRanges();
		selection?.addRange(range);
	}

	onMount(() => copyButton?.focus());
</script>

<div class="grid min-w-0 gap-6">
	<div class="grid min-w-0 gap-3">
		{#if inline}
			<h3 class="text-base font-semibold">{title}</h3>
		{:else}
			<Dialog.Title class="pr-8 text-base leading-6 font-semibold">{title}</Dialog.Title>
		{/if}
		<div
			bind:this={secret}
			tabindex="0"
			role="textbox"
			aria-readonly="true"
			aria-label={m.tokens_secret_aria({ name: token.name })}
			aria-describedby="{uid}-advice"
			onfocus={selectSecret}
			class="rounded-lg border border-edge bg-raised px-4 py-3 font-mono text-base leading-7 break-all select-all"
		>
			{token.plaintext}
		</div>
		<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
			<CopyTextButton
				bind:ref={copyButton}
				text={token.plaintext}
				label={m.tokens_copy_token()}
				onselecttext={selectSecret}
				{oncopied}
			/>
			<!-- Keyed, so a repeated reminder is a new text and is read out again. -->
			<div role="status" id="{uid}-advice" class="min-w-0 flex-1 basis-56">
				{#key reminders}
					<p class={recopyable ? 'text-muted-foreground' : 'font-medium text-attention-ink'}>
						{advice}
					</p>
				{/key}
			</div>
		</div>
	</div>

	<section aria-labelledby="{uid}-connect" class="min-w-0 border-t pt-5">
		<h4 id="{uid}-connect" class="mb-4 text-base font-semibold">{m.tokens_connect_heading()}</h4>
		{#if options.current}
			<ConnectSnippets
				baseUrl={page.data.gatewayUrl}
				models={options.current.models}
				aliases={options.current.aliases}
				defaultModel={options.current.defaultModel}
				hasConnection={options.current.hasConnection}
				token={token.plaintext}
			/>
		{:else}
			<div class="min-h-96"><SkeletonLines lines={6} /></div>
		{/if}
	</section>

	<div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t pt-5">
		<div class="min-w-0 flex-1 basis-56"><FirstRequest tokenId={token.id} /></div>
		{#if ondone}<Button variant="outline" class="border-edge" onclick={ondone}>
				{m.tokens_done()}
			</Button>{/if}
	</div>
</div>
