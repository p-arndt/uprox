<script lang="ts">
	// The course of a figure that is already written out, so it is hidden from assistive technology.
	let {
		values,
		active = null,
		class: className = 'h-10 w-full'
	}: {
		/** one per point in time; null where nothing was measured */
		values: readonly (number | null)[];
		/** the point that is pointed at elsewhere; the others step back */
		active?: number | null;
		/** size and text colour, which is the colour of the bars */
		class?: string;
	} = $props();

	const peak = $derived(Math.max(0, ...values.map((v) => v ?? 0)));
	const slot = $derived(100 / values.length);
	// Many bars have no room for gaps between them and become one shape.
	const gap = $derived(values.length > 60 ? 0 : slot * 0.28);

	function bar(value: number | null, i: number): string {
		if (!value || peak <= 0) return '';
		// what is there stays visible beside a high peak
		const height = Math.max(5, (value / peak) * 100);
		return `M${(i * slot + gap / 2).toFixed(3)} 100v${(-height).toFixed(2)}h${(slot - gap).toFixed(3)}V100Z`;
	}
</script>

<svg
	class="block fill-current {className}"
	viewBox="0 0 100 100"
	preserveAspectRatio="none"
	aria-hidden="true"
>
	<path
		d={values.map(bar).join('')}
		class="transition-opacity duration-100 {active === null ? '' : 'opacity-35'}"
	/>
	{#if active !== null}<path d={bar(values[active] ?? null, active)} />{/if}
</svg>
