<script lang="ts">
	import { formatUsdFixed } from '#lib/format.ts';
	import { costKind } from './outcome';
	import type { RequestEntry } from './types';

	let { entry }: { entry: RequestEntry } = $props();
	const kind = $derived(costKind(entry));
</script>

{#if kind === 'priced'}
	<span class="tabular-nums">{formatUsdFixed(Number(entry.costUsd ?? 0), 4)}</span>
{:else if kind === 'cached'}
	Cached
{:else if kind === 'unpriced'}
	<span class="text-muted-foreground">No price</span>
{:else}
	<span class="text-muted-foreground">
		<span aria-hidden="true">—</span><span class="sr-only">No cost</span>
	</span>
{/if}
