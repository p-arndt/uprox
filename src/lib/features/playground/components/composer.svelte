<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import Send from '@lucide/svelte/icons/send';
	import Square from '@lucide/svelte/icons/square';

	let {
		value = $bindable(''),
		busy,
		disabled = false,
		placeholder,
		sendLabel,
		onsend,
		onstop
	}: {
		value: string;
		busy: boolean;
		disabled?: boolean;
		placeholder: string;
		sendLabel: string;
		onsend: () => void;
		onstop: () => void;
	} = $props();

	function onkeydown(event: KeyboardEvent) {
		// Enter sends; Shift+Enter keeps a line break, and IME composition is left alone
		if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
		event.preventDefault();
		if (!busy && value.trim() && !disabled) onsend();
	}
</script>

<div class="flex items-end gap-2 tile p-2">
	<Textarea
		bind:value
		{placeholder}
		rows={2}
		aria-label={placeholder}
		class="min-h-[44px] flex-1 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
		{onkeydown}
	/>
	{#if busy}
		<Button variant="outline" class="rounded-lg" onclick={onstop}>
			<Square class="size-3.5" />
			Stop
		</Button>
	{:else}
		<Button class="rounded-lg" disabled={disabled || !value.trim()} onclick={onsend}>
			<Send class="size-3.5" />
			{sendLabel}
		</Button>
	{/if}
</div>
