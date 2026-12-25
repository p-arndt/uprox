<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { formatCount, formatCountCompact } from '#lib/format.ts';

	let {
		value,
		compact = false,
		unit
	}: {
		/** null shows a dash */
		value: number | null | undefined;
		/** 1.2M instead of 1,204,311; the exact figure stays in the tooltip */
		compact?: boolean;
		/** singular and plural, e.g. ['request', 'requests'] */
		unit?: [string, string];
	} = $props();
</script>

{#if value == null}
	<span class="text-muted-foreground">
		<span aria-hidden="true">—</span><span class="sr-only">{m.components_not_available()}</span>
	</span>
{:else}
	<span class="tabular-nums" title={compact ? formatCount(value) : undefined}>
		{compact ? formatCountCompact(value) : formatCount(value)}{unit
			? ` ${unit[value === 1 ? 0 : 1]}`
			: ''}
	</span>
{/if}
