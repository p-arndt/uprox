<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { onDestroy } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import Check from '@lucide/svelte/icons/check';
	import Copy from '@lucide/svelte/icons/copy';
	import X from '@lucide/svelte/icons/x';

	let {
		text,
		label = m.copy_button_label(),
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
	{result === 'copied' ? m.copy_button_copied() : result === 'failed' ? m.copy_button_failed() : ''}
</span>
