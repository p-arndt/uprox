<script lang="ts">
	import Delta from '#lib/components/data/delta.svelte';
	import type { HeadlineFigure } from '#lib/features/usage/headline.ts';

	// Neutral on purpose: more spend is a fact here, not an error.
	let { change }: { change: NonNullable<HeadlineFigure['change']> | null } = $props();
</script>

<Delta value={change?.amount ?? null} unit={change?.unit === 'points' ? ' points' : '%'} />
