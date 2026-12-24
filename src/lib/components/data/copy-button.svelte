<script lang="ts">
	import { onDestroy } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import Check from '@lucide/svelte/icons/check';
	import Copy from '@lucide/svelte/icons/copy';
	import X from '@lucide/svelte/icons/x';

	let {
		text,
		label = 'Copy',
		class: className = ''
	}: {
		text: string;
		/** names what is copied, e.g. "Copy token" */
		label?: string;
		class?: string;
	} = $props();

	let result = $state<'copied' | 'failed' | null>(null);
	let timer: ReturnType<typeof setTimeout> | undefined;

	async function copy() {
		clearTimeout(timer);
		try {
			// Undefined on plain http, which self-hosted instances do use.
			await navigator.clipboard.writeText(text);
			result = 'copied';
		} catch {
			result = 'failed';
		}
		timer = setTimeout(() => (result = null), 2000);
	}

	onDestroy(() => clearTimeout(timer));
</script>

<Button
	variant="ghost"
	size="icon-sm"
	class={className}
	aria-label={label}
	title={label}
	onclick={copy}
>
	{#if result === 'copied'}<Check />{:else if result === 'failed'}<X
			class="text-alarm"
		/>{:else}<Copy />{/if}
</Button>
<span class="sr-only" role="status">
	{result === 'copied'
		? 'Copied'
		: result === 'failed'
			? 'Copying failed. Select the text instead.'
			: ''}
</span>
