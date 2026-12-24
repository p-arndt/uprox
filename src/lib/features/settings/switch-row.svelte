<script lang="ts">
	import { Switch } from '$lib/components/ui/switch/index.js';

	let {
		name,
		label,
		hint,
		checked = $bindable()
	}: { name: string; label: string; hint?: string; checked: boolean } = $props();

	const id = $props.id();
</script>

<!-- The switch sits next to its label, not at the far edge, so the two read as one. -->
<div class="flex items-start gap-3">
	<Switch
		{id}
		{name}
		bind:checked
		class="mt-px"
		aria-describedby={hint ? `${id}-hint` : undefined}
	/>
	<div class="min-w-0">
		<label for={id} class="font-medium">{label}</label>
		{#if hint}<p id="{id}-hint" class="mt-0.5 text-muted-foreground">{hint}</p>{/if}
	</div>
</div>
