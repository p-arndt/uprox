<script lang="ts">
	import { sparklineBars } from '#lib/features/tokens/sparkline.ts';

	// Seven daily request counts, oldest first, drawn as bars on one shared baseline.
	let { values, label }: { values: number[]; label: string } = $props();

	const HEIGHT = 16;
	const BAR = 3;
	const GAP = 2;
	const total = $derived(values.reduce((sum, v) => sum + v, 0));
	const bars = $derived(sparklineBars(values, HEIGHT));
	const width = $derived(values.length * (BAR + GAP) - GAP);
</script>

<svg
	role="img"
	aria-label={label}
	viewBox="0 0 {width} {HEIGHT}"
	{width}
	height={HEIGHT}
	class="shrink-0 text-muted-foreground/60"
>
	<title>{label}: {total} {total === 1 ? 'request' : 'requests'} in 7 days</title>
	{#each bars as h, i (i)}
		<rect x={i * (BAR + GAP)} y={HEIGHT - h} width={BAR} height={h} rx="1" fill="currentColor" />
	{/each}
</svg>
