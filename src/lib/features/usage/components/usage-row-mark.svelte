<script lang="ts">
	import ModelMark from '#lib/components/brand/model-mark.svelte';
	import type { ProjectColour } from '#lib/components/brand/project-colours.ts';
	import ProjectMark from '#lib/components/brand/project-mark.svelte';
	import {
		NULL_VALUE,
		OTHERS_KEY,
		valueLabel,
		type UsageDimension
	} from '#lib/features/usage/group.ts';

	// The sign of a row, left of its name. The name itself is UsageRowName's job.
	let {
		dim,
		value,
		label,
		colour,
		large = false
	}: {
		dim: UsageDimension;
		value: string;
		label: string;
		colour?: ProjectColour;
		/** beside a name with a second line */
		large?: boolean;
	} = $props();

	const real = $derived(value !== NULL_VALUE && value !== OTHERS_KEY);
</script>

{#if dim === 'model' || dim === 'provider'}
	<ModelMark model={real ? value : null} class={large ? 'size-8' : 'size-5 rounded-md'} />
{:else if real && dim === 'project'}
	<ProjectMark name={valueLabel(dim, value, label)} {colour} class={large ? 'size-8' : 'size-5'} />
{/if}
