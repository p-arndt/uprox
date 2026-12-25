<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { onDestroy } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import Check from '@lucide/svelte/icons/check';
	import Copy from '@lucide/svelte/icons/copy';

	// CopyButton is an icon. Where copying is the point of the screen it needs a label.
	let {
		text,
		label,
		variant = 'default',
		ref = $bindable(null),
		onselecttext,
		oncopied
	}: {
		text: string;
		label: string;
		variant?: 'default' | 'outline';
		ref?: HTMLElement | null;
		/** selects the text on the page, for browsers that refuse clipboard access */
		onselecttext: () => void;
		oncopied?: () => void;
	} = $props();

	let result = $state<'copied' | 'blocked' | null>(null);
	let timer: ReturnType<typeof setTimeout> | undefined;
	const shortcut = $derived(
		typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.userAgent)
			? '⌘C'
			: 'Ctrl+C'
	);

	async function copy() {
		clearTimeout(timer);
		try {
			await navigator.clipboard.writeText(text);
			result = 'copied';
			oncopied?.();
			timer = setTimeout(() => (result = null), 2000);
		} catch {
			result = 'blocked';
			onselecttext();
		}
	}

	onDestroy(() => clearTimeout(timer));
</script>

<Button bind:ref {variant} onclick={copy}>
	{#if result === 'copied'}<Check aria-hidden="true" />{:else}<Copy aria-hidden="true" />{/if}
	<!-- Both labels share one cell, so the button keeps its width. -->
	<span class="grid text-left *:[grid-area:1/1]">
		<span class={result === 'copied' ? 'invisible' : ''}>{label}</span>
		<span class={result === 'copied' ? '' : 'invisible'}>{m.connect_copied()}</span>
	</span>
</Button>
<span role="status" class={result === 'blocked' ? 'text-attention-ink' : 'sr-only'}>
	{result === 'copied'
		? m.connect_copied()
		: result === 'blocked'
			? m.connect_copy_blocked({ shortcut })
			: ''}
</span>
