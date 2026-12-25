<script lang="ts">
	import { onMount } from 'svelte';
	import { deserialize } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import SkeletonLines from '#lib/components/data/skeleton-lines.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import CopyTextButton from '#lib/features/connect/copy-text-button.svelte';
	import type { TokenSecret } from './token-form';
	import type { TokenRow } from './tokens';

	let { token, onclose }: { token: TokenRow; onclose: () => void } = $props();

	let secret = $state.raw<string | null>(null);
	let problem = $state<string | null>(null);
	let field = $state<HTMLElement | null>(null);

	async function load() {
		problem = null;
		const body = new FormData();
		body.set('id', token.id);
		try {
			const res = await fetch('/app/tokens?/reveal', {
				method: 'POST',
				body,
				headers: { 'x-sveltekit-action': 'true' }
			});
			const result = deserialize(await res.text());
			if (result.type === 'success') {
				secret = (result.data?.token as TokenSecret).plaintext;
			} else if (result.type === 'failure') {
				problem = String(result.data?.message ?? m.tokens_reveal_failed());
			} else {
				problem =
					result.type === 'error' && result.status === 403
						? m.tokens_not_allowed()
						: m.tokens_no_answer();
			}
		} catch {
			problem = m.tokens_no_answer();
		}
	}

	function select() {
		if (field) getSelection()?.selectAllChildren(field);
	}

	onMount(() => void load());
</script>

<Dialog.Header class="pr-8 text-left">
	<Dialog.Title class="text-base leading-6 font-semibold">{token.name}</Dialog.Title>
	{#if secret}
		<Dialog.Description class="text-sm">{m.tokens_reveal_audited()}</Dialog.Description>
	{/if}
</Dialog.Header>
{#if secret}
	<div
		bind:this={field}
		tabindex="0"
		role="textbox"
		aria-readonly="true"
		aria-label={m.tokens_secret_aria({ name: token.name })}
		onfocus={select}
		class="rounded-lg border border-edge bg-raised px-4 py-3 font-mono text-base leading-7 break-all select-all"
	>
		{secret}
	</div>
	<div class="flex flex-wrap items-center justify-between gap-2">
		<CopyTextButton text={secret} label={m.tokens_copy_token()} onselecttext={select} />
		<Button variant="outline" class="border-edge" onclick={onclose}>{m.tokens_done()}</Button>
	</div>
{:else if problem}
	<div role="alert" class="flex flex-wrap items-center justify-between gap-3">
		<p>{problem}</p>
		<Button variant="outline" class="border-edge" onclick={load}>{m.tokens_try_again()}</Button>
	</div>
{:else}
	<div class="min-h-32"><SkeletonLines lines={3} /></div>
{/if}
