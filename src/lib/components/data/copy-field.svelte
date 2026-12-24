<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import CopyButton from './copy-button.svelte';
	import Eye from '@lucide/svelte/icons/eye';
	import EyeOff from '@lucide/svelte/icons/eye-off';

	let {
		value,
		label,
		secret = false
	}: {
		value: string;
		/** what the value is, e.g. "Token"; names the field and its buttons */
		label: string;
		/** hidden until revealed; copying works either way */
		secret?: boolean;
	} = $props();

	let revealed = $state(false);
	const hidden = $derived(secret && !revealed);
	const id = $props.id();
</script>

<div>
	<p {id} class="mb-1.5 font-medium">{label}</p>
	<div
		role="group"
		aria-labelledby={id}
		class="flex min-h-9 items-center rounded-lg border border-edge bg-raised pl-3"
	>
		<code class="min-w-0 flex-1 py-1.5 leading-5 {hidden ? 'truncate select-none' : 'break-all'}">
			{#if hidden}
				<span aria-hidden="true">{'•'.repeat(24)}</span><span class="sr-only">Hidden</span>
			{:else}
				{value}
			{/if}
		</code>
		{#if secret}
			<Button
				variant="ghost"
				size="icon-sm"
				aria-label="Show {label.toLowerCase()}"
				aria-pressed={revealed}
				onclick={() => (revealed = !revealed)}
			>
				{#if revealed}<EyeOff />{:else}<Eye />{/if}
			</Button>
		{/if}
		<CopyButton text={value} label="Copy {label.toLowerCase()}" class="mr-0.5" />
	</div>
</div>
