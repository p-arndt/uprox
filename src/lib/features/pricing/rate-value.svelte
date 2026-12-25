<script lang="ts">
	import { formatRate, rateDecimals, type Rate } from './pricing';
	import { m } from '#lib/paraglide/messages.js';

	let {
		rate,
		decimals = 2
	}: {
		/** null shows a dash */
		rate: Rate | number | null;
		/** the most decimals in the column; shorter values are padded so the points line up */
		decimals?: number;
	} = $props();

	const value = $derived(rate === null || typeof rate === 'number' ? rate : rate.value);
	const auto = $derived(rate !== null && typeof rate !== 'number' && rate.auto);
</script>

{#if value === null}
	<span class="text-muted-foreground">
		<span aria-hidden="true">—</span><span class="sr-only">{m.models_not_available()}</span>
	</span>
{:else}
	<span class="tabular-nums {auto ? 'text-muted-foreground' : ''}">
		{formatRate(value)}<span class="invisible" aria-hidden="true">
			{'0'.repeat(Math.max(0, decimals - rateDecimals(value)))}
		</span>
	</span>{#if auto}<span class="block text-xs text-muted-foreground">{m.models_auto()}</span>{/if}
{/if}
