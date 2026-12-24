<script lang="ts">
	// The button inside a sortable column header. The th around it carries aria-sort.
	let {
		label,
		active,
		dir,
		numeric = false,
		onclick
	}: {
		label: string;
		active: boolean;
		dir: 'asc' | 'desc';
		numeric?: boolean;
		onclick: () => void;
	} = $props();
</script>

<!-- The arrow always takes its space, so sorting does not move the columns. It sits
     outside the figures' edge for numeric columns. -->
<button
	type="button"
	{onclick}
	class="group/sort inline-flex min-h-7 items-center gap-1 rounded-sm hover:text-foreground {active
		? 'text-foreground'
		: ''} {numeric ? 'flex-row-reverse' : ''}"
>
	{label}
	<svg
		viewBox="0 0 8 8"
		class="size-2 {active
			? ''
			: 'opacity-0 group-hover/sort:opacity-50 group-focus-visible/sort:opacity-50'}"
		aria-hidden="true"
	>
		<path d={dir === 'asc' || !active ? 'M4 1 7.5 7H.5Z' : 'M4 7 7.5 1H.5Z'} fill="currentColor" />
	</svg>
</button>
