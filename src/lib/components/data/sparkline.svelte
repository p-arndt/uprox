<script lang="ts">
	// A trend beside a figure that is already written out, so it is hidden from
	// assistive technology.
	let { values, class: className = 'h-6 w-24' }: { values: number[]; class?: string } = $props();

	const peak = $derived(Math.max(0, ...values));
	const path = $derived(
		values
			.map((v, i) => {
				const x = (i / (values.length - 1)) * 100;
				const y = 100 - (v / peak) * 100;
				return `${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`;
			})
			.join(' ')
	);
</script>

{#if peak > 0 && values.length > 1}
	<svg class={className} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
		<path
			d={path}
			fill="none"
			class="stroke-series-1"
			stroke-width="1.5"
			stroke-linejoin="round"
			vector-effect="non-scaling-stroke"
		/>
	</svg>
{/if}
