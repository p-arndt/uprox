<script lang="ts">
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';

	let { value = $bindable('') }: { value: string } = $props();
	let open = $state(false);
</script>

<Collapsible.Root bind:open class="space-y-2">
	<Collapsible.Trigger
		class="inline-flex items-center gap-1.5 rounded-lg text-sm text-muted-foreground hover:text-foreground"
	>
		<ChevronDown class="size-3.5 transition-transform {open ? '' : '-rotate-90'}" />
		System prompt
		{#if value.trim() && !open}
			<span class="mono-data text-[11px] text-foreground">set</span>
		{/if}
	</Collapsible.Trigger>
	<Collapsible.Content>
		<Textarea
			bind:value
			rows={3}
			placeholder="You are a concise assistant."
			aria-label="System prompt"
			class="rounded-lg"
		/>
	</Collapsible.Content>
</Collapsible.Root>
