<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cn } from '#lib/utils.js';

	// One row of a settings group: what it is on the left, the control on the
	// right. `stacked` puts the control below for wide inputs (URLs, emails).

	let {
		label,
		description,
		for: htmlFor,
		stacked = false,
		dimmed = false,
		children
	}: {
		label: string;
		description?: string;
		/** the control's id, so clicking the label focuses or toggles it */
		for?: string;
		stacked?: boolean;
		/** the row depends on a setting that is off */
		dimmed?: boolean;
		children?: Snippet;
	} = $props();
</script>

<div
	class={cn(
		'flex gap-x-6 gap-y-2.5 px-4 py-3.5 transition-opacity',
		stacked ? 'flex-col' : 'flex-col sm:flex-row sm:items-center sm:justify-between',
		dimmed && 'opacity-50'
	)}
>
	<div class="min-w-0 space-y-0.5 sm:flex-1">
		<label for={htmlFor} class="block text-sm font-medium">{label}</label>
		{#if description}
			<p class="text-xs leading-relaxed text-muted-foreground">{description}</p>
		{/if}
	</div>
	{#if children}
		<div class={cn('shrink-0', stacked && 'w-full sm:max-w-sm')}>
			{@render children()}
		</div>
	{/if}
</div>
