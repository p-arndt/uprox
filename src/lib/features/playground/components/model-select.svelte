<script lang="ts">
	import { NativeSelect, NativeSelectOption } from '#lib/components/ui/native-select/index.js';
	import type { PlaygroundModelOption } from '../types.ts';

	let {
		models,
		value,
		label,
		onchange
	}: {
		models: PlaygroundModelOption[];
		value: string;
		label: string;
		onchange: (model: string) => void;
	} = $props();
</script>

<NativeSelect
	aria-label={label}
	{value}
	size="sm"
	onchange={(event: Event) => onchange((event.currentTarget as HTMLSelectElement).value)}
>
	{#each models as option (option.model)}
		<NativeSelectOption value={option.model}>
			{option.model} · {option.providerLabel}
		</NativeSelectOption>
	{/each}
</NativeSelect>
