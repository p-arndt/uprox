<script lang="ts">
	import Delta from '#lib/components/data/delta.svelte';
	import type { HeadlineFigure } from '#lib/features/usage/headline.ts';

	// Neutral on purpose: more spend is a fact here, not an error.
	let { change }: { change: NonNullable<HeadlineFigure['change']> | null } = $props();
	const points = $derived(change?.unit === 'points' ? change.amount : null);
</script>

{#if change?.unit === 'percent'}
	<Delta value={change.amount} />
{:else if points !== null && Math.abs(points) >= 0.05}
	<span class="tabular-nums">
		{points > 0 ? 'Up' : 'Down'}
		{Math.abs(points).toFixed(1)} points
	</span>
{:else if points !== null}
	Unchanged
{:else}
	<Delta value={null} />
{/if}
