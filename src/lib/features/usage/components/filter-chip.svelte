<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import { m } from '#lib/paraglide/messages.js';

	let {
		name,
		value,
		onremove
	}: {
		/** what is filtered, e.g. "Project" */
		name: string;
		value: string;
		onremove: () => void;
	} = $props();
</script>

<span class="inline-flex min-h-8 max-w-full items-center rounded-lg bg-muted pl-2.5">
	<span class="min-w-0 truncate">
		<span class="text-muted-foreground">{name}:</span>
		{value}
	</span>
	<button
		type="button"
		class="ml-1 flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground pointer-coarse:size-11"
		aria-label={m.usage_remove_filter({ name, value })}
		onclick={onremove}
	>
		<X class="size-3.5" aria-hidden="true" />
	</button>
</span>
