<script lang="ts">
	import { Switch } from '#lib/components/ui/switch/index.js';
	import SettingsRow from './settings-row.svelte';

	// The Switch itself doesn't submit, so a hidden field carries the value as
	// "true"/"false" under `name`.

	let {
		name,
		label,
		description,
		checked = $bindable(false)
	}: { name: string; label: string; description?: string; checked?: boolean } = $props();
</script>

<input type="hidden" {name} value={String(checked)} />
<SettingsRow {label} {description} for={name}>
	<Switch id={name} bind:checked />
</SettingsRow>
