<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	let {
		value,
		unit = '%',
		tone = 'neutral'
	}: {
		/** signed change against the previous period; null when there is none */
		value: number | null;
		/** points: the change of a figure that is itself a percentage */
		unit?: '%' | ' points';
		/** cost: a steep rise asks for attention */
		tone?: 'cost' | 'neutral';
	} = $props();

	// Below 0.05 the rounded figure reads 0.0, which must not carry a direction.
	const flat = $derived(value !== null && Math.abs(value) < 0.05);
	// Past a doubling, a tenth of a percent says nothing.
	const amount = $derived(
		value === null ? '' : Math.abs(value).toFixed(Math.abs(value) < 100 ? 1 : 0)
	);
	const steep = $derived(tone === 'cost' && value !== null && value >= 25);
</script>

{#if value === null}
	<span class="text-muted-foreground">{m.delta_no_earlier_data()}</span>
{:else}
	<span
		class="whitespace-nowrap tabular-nums {steep ? 'text-attention-ink' : 'text-muted-foreground'}"
	>
		{#if flat}
			{m.delta_unchanged()}
		{:else}
			<svg viewBox="0 0 8 8" class="mr-0.5 inline size-2" aria-hidden="true">
				<path d={value > 0 ? 'M4 1 7.5 7H.5Z' : 'M4 7 7.5 1H.5Z'} fill="currentColor" />
			</svg><span class="sr-only">{value > 0 ? m.delta_up() : m.delta_down()}</span>
			{amount}{unit}
		{/if}
	</span>
{/if}
