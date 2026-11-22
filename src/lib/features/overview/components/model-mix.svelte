<script lang="ts">
	import type { ModelShare } from '#lib/features/overview/types.ts';
	import { formatPct, formatUsd } from '#lib/format.ts';
	import TileHead from './tile-head.svelte';

	let { models, class: className = '' }: { models: ModelShare[]; class?: string } = $props();

	// Literal class names so Tailwind generates them; slot order follows the spend ranking.
	const SERIES_CLASS = [
		'bg-series-1',
		'bg-series-2',
		'bg-series-3',
		'bg-series-4',
		'bg-series-5'
	] as const;

	function swatchClass(index: number, model: string | null): string {
		if (model === null) return 'bg-series-other';
		return SERIES_CLASS[index] ?? 'bg-series-other';
	}

	const total = $derived(models.reduce((sum, m) => sum + m.spendUsd, 0));
</script>

<article class="flex h-full min-w-0 flex-col gap-4 tile p-5 {className}">
	<TileHead title="Model mix" meta={formatUsd(total)} />

	{#if models.length === 0}
		<p class="text-sm text-muted-foreground">No model usage this month.</p>
	{:else}
		<div
			class="flex h-3 overflow-hidden rounded-full bg-muted"
			role="img"
			aria-label="Spend by model"
		>
			{#each models as m, i (i)}
				<span
					class="h-full {swatchClass(i, m.model)}"
					style="width: {m.share * 100}%"
					title={m.model ?? 'Other'}
				></span>
			{/each}
		</div>

		<ul class="flex flex-col gap-2.5 text-sm">
			{#each models as m, i (i)}
				<li class="grid grid-cols-[0.5rem_minmax(0,1fr)_auto_2.5rem] items-center gap-x-2.5">
					<span class="size-2 rounded-sm {swatchClass(i, m.model)}"></span>
					{#if m.model === null}
						<span class="truncate text-muted-foreground">Other</span>
					{:else}
						<code class="truncate font-mono text-xs">{m.model}</code>
					{/if}
					<span class="tabular-nums">{formatUsd(m.spendUsd)}</span>
					<span class="text-right text-xs text-muted-foreground tabular-nums"
						>{formatPct(m.share, 0)}</span
					>
				</li>
			{/each}
		</ul>
	{/if}
</article>
