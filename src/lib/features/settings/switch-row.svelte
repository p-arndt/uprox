<script lang="ts">
	import { Switch } from '#lib/components/ui/switch/index.js';
	import LimitRow from '#lib/features/limits/limit-row.svelte';

	let {
		name,
		label,
		hint,
		checked = $bindable()
	}: { name: string; label: string; hint?: string; checked: boolean } = $props();

	const id = $props.id();
</script>

<LimitRow {id} title={label} rule={hint} single>
	<div class="flex h-9 items-center">
		<Switch {id} {name} bind:checked aria-describedby={hint ? `${id}-rule` : undefined} />
	</div>
</LimitRow>
