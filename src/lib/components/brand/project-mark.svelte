<script lang="ts">
	import { hashOf, projectColour, type ProjectColour } from './project-colours';

	// Every project gets its own mark, folded from the triangles of the logo. It is derived
	// from the name, so nobody has to upload anything, and it is mirrored, so it reads as a sign.
	let {
		name,
		colour = projectColour(name),
		class: className = 'size-7'
	}: {
		name: string;
		/** from `projectColours`, where several projects stand together */
		colour?: ProjectColour;
		class?: string;
	} = $props();

	const TRIANGLES = ['0,0 12,0 0,12', '0,0 12,0 12,12', '12,0 12,12 0,12', '0,0 12,12 0,12'];

	const hash = $derived(hashOf(name));
	const upper = $derived(TRIANGLES[(hash >>> 8) % 4]);
	const lower = $derived(TRIANGLES[(hash >>> 13) % 4]);
</script>

<!-- Filled, but muted: the mark helps to find a row, the figures are what is read. -->
<svg
	viewBox="0 0 24 24"
	class="shrink-0 rounded-[24%] {className}"
	style:--hue={colour.hue}
	style:--shift={colour.shift * 0.7}
	aria-hidden="true"
>
	<rect width="24" height="24" class="base" />
	{#each ['', 'translate(24 0) scale(-1 1)'] as side (side)}
		<g transform={side}>
			<polygon points={upper} class="upper" />
			<polygon points={lower} transform="translate(0 12)" class="lower" />
		</g>
	{/each}
</svg>

<style>
	.base {
		fill: light-dark(
			oklch(calc(0.66 + var(--shift)) 0.07 var(--hue)),
			oklch(calc(0.4 + var(--shift)) 0.05 var(--hue))
		);
	}
	.upper {
		fill: light-dark(
			oklch(calc(0.87 + var(--shift)) 0.04 var(--hue)),
			oklch(calc(0.66 + var(--shift)) 0.065 var(--hue))
		);
	}
	.lower {
		fill: light-dark(
			oklch(calc(0.78 + var(--shift)) 0.055 var(--hue)),
			oklch(calc(0.53 + var(--shift)) 0.06 var(--hue))
		);
	}
</style>
