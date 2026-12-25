<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { formatUsd, formatUsdCompact, formatUsdRate } from '#lib/format.ts';

	let {
		value,
		format = 'exact',
		digits
	}: {
		/** USD; null shows a dash */
		value: number | string | null | undefined;
		/** rate: price per million tokens */
		format?: 'exact' | 'compact' | 'rate';
		/** fixed decimals, so the points line up in a column */
		digits?: number;
	} = $props();

	const amount = $derived(value == null ? null : Number(value));
	const text = $derived.by(() => {
		if (amount === null || !Number.isFinite(amount)) return null;
		if (digits !== undefined) {
			const fixed = { minimumFractionDigits: digits, maximumFractionDigits: digits };
			return `$${amount.toLocaleString('en-US', fixed)}`;
		}
		if (format === 'compact') return formatUsdCompact(amount);
		return format === 'rate' ? formatUsdRate(amount) : formatUsd(amount);
	});
</script>

{#if text === null}
	<span class="text-muted-foreground">
		<span aria-hidden="true">—</span><span class="sr-only">{m.components_not_available()}</span>
	</span>
{:else}
	<span class="tabular-nums" title={format === 'compact' ? formatUsd(amount) : undefined}>
		{text}
	</span>
{/if}
