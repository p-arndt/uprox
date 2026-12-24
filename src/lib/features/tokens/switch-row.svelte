<script lang="ts">
	import { Switch } from '$lib/components/ui/switch/index.js';

	let {
		name,
		label,
		hint,
		checked = $bindable()
	}: { name: string; label: string; hint: string; checked: boolean } = $props();

	const uid = $props.id();
</script>

<div class="flex items-start justify-between gap-6">
	<div class="min-w-0">
		<label for={uid} class="font-medium">{label}</label>
		<p id="{uid}-hint" class="mt-0.5 max-w-[60ch] text-muted-foreground">{hint}</p>
	</div>
	<Switch id={uid} {name} bind:checked aria-describedby="{uid}-hint" />
</div>
