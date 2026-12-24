<script lang="ts">
	import { projectColour } from './project-colours';

	// People are round and projects square, so the two can be told apart in the same list.
	let { name, class: className = 'size-10 text-sm' }: { name: string; class?: string } = $props();

	const initials = $derived.by(() => {
		// an address stands in for a name where an account is gone: "dana.vogel@…"
		const words = (name.split('@')[0] ?? '').split(/[\s._-]+/).filter(Boolean);
		const letters = words.length > 1 ? [words[0], words.at(-1)] : [words[0]];
		return letters.map((word) => [...(word ?? '')][0] ?? '').join('');
	});
	const colour = $derived(projectColour(name));
</script>

<span
	class="mark grid shrink-0 place-items-center rounded-full font-semibold uppercase select-none {className}"
	style:--hue={colour.hue}
	aria-hidden="true"
>
	{initials}
</span>

<style>
	.mark {
		background: light-dark(oklch(0.91 0.035 var(--hue)), oklch(0.34 0.045 var(--hue)));
		color: light-dark(oklch(0.42 0.09 var(--hue)), oklch(0.86 0.06 var(--hue)));
	}
</style>
