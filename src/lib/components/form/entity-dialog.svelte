<script lang="ts">
	import type { Snippet } from 'svelte';
	import * as Dialog from '$lib/components/ui/dialog/index.js';

	// The page holds the selected entity and clears it in onClose, so the dialog has no
	// open state of its own.
	let {
		open,
		onClose,
		title,
		description,
		class: className = '',
		children
	}: {
		open: boolean;
		onClose: () => void;
		title: string;
		description?: string | Snippet;
		/** width, e.g. 'sm:max-w-xl' */
		class?: string;
		children: Snippet;
	} = $props();
</script>

<Dialog.Root {open} onOpenChange={(value) => !value && onClose()}>
	<Dialog.Content class="max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto rounded-xl {className}">
		<Dialog.Header class="pr-8 text-left">
			<Dialog.Title class="text-base leading-6 font-semibold">{title}</Dialog.Title>
			{#if description}
				<Dialog.Description class="text-sm">
					{#if typeof description === 'string'}{description}{:else}{@render description()}{/if}
				</Dialog.Description>
			{/if}
		</Dialog.Header>
		{@render children()}
	</Dialog.Content>
</Dialog.Root>
