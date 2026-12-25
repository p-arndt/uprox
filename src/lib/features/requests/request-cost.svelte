<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { formatUsdFixed } from '#lib/format.ts';
	import { costKind } from './outcome';
	import type { RequestEntry } from './types';

	let { entry }: { entry: RequestEntry } = $props();
	const kind = $derived(costKind(entry));
</script>

{#if kind === 'priced'}
	<span class="tabular-nums">{formatUsdFixed(Number(entry.costUsd ?? 0), 4)}</span>
{:else if kind === 'cached'}
	{m.request_cost_cached()}
{:else if kind === 'unpriced'}
	<span class="text-muted-foreground">{m.request_cost_unpriced()}</span>
{:else}
	<span class="text-muted-foreground">
		<span aria-hidden="true">—</span><span class="sr-only">{m.request_cost_none()}</span>
	</span>
{/if}
