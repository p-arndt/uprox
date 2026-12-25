<script lang="ts">
	import { untrack } from 'svelte';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { m } from '#lib/paraglide/messages.js';

	let { initial = false }: { initial?: boolean } = $props();

	let checked = $state(untrack(() => initial));
	const id = $props.id();
</script>

<!-- Always submitted, so that switching off differs from not showing the switch. -->
<input type="hidden" name="nativeResponses" value={String(checked)} />
<div class="flex min-h-9 items-center justify-between gap-4">
	<label for={id} class="font-medium">{m.connections_responses_api()}</label>
	<Switch {id} bind:checked />
</div>
