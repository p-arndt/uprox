<script lang="ts">
	// The "merging routes" u: the left arm curves into the right stem, two paths
	// becoming one endpoint. Drawn inline (not an <img>) so the arm follows
	// currentColor and the stem follows the brand tokens in both color modes.
	let {
		class: className = '',
		accent = 'var(--brand-strong)'
	}: {
		class?: string;
		/** stroke color of the stem; the brand panel passes the bright lime */
		accent?: string;
	} = $props();
</script>

<svg
	viewBox="0 0 64 64"
	class={className}
	fill="none"
	stroke-width="6"
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
>
	<path d="M18 12V40Q18 52 31 52H46" stroke="currentColor" />
	<path d="M46 12V52" stroke={accent} />
</svg>
