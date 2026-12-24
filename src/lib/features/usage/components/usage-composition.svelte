<script lang="ts">
	import { formatCost } from '#lib/features/requests/money.ts';
	import { COMPOSITION_REST_KEY, compositionBars } from '#lib/features/usage/composition.ts';
	import { projectColours } from '#lib/components/brand/project-colours.ts';
	import { dimensionLabel } from '#lib/features/usage/group.ts';
	import type { UsageDonutPanel } from '#lib/features/usage/types.ts';
	import { formatPct } from '#lib/format.ts';
	import UsageRowMark from './usage-row-mark.svelte';
	import UsageRowName from './usage-row-name.svelte';

	let {
		panels,
		total
	}: {
		panels: UsageDonutPanel[];
		/** spend of the whole window */
		total: number;
	} = $props();

	const lists = $derived(
		panels
			.map((p) => ({ dim: p.dim, bars: compositionBars(p.rows, total) }))
			.filter((l) => l.bars.length)
	);
</script>

{#if lists.length === 0}
	<p class="text-muted-foreground">No spend in this range.</p>
{:else}
	<div class="grid gap-x-12 gap-y-8 md:grid-cols-2 xl:grid-cols-3">
		{#each lists as list (list.dim)}
			{const marks = $derived(
				projectColours(list.bars.filter((b) => b.key !== COMPOSITION_REST_KEY).map((b) => b.label))
			)}
			<section aria-labelledby="composition-{list.dim}" class="min-w-0">
				<h3 id="composition-{list.dim}" class="mb-3 font-medium">
					Spend by {dimensionLabel(list.dim).toLowerCase()}
				</h3>
				<ol class="grid gap-3">
					{#each list.bars as bar (bar.key)}
						<li>
							<p class="flex items-baseline justify-between gap-4">
								{#if bar.key === COMPOSITION_REST_KEY}
									<span class="text-muted-foreground">{bar.label}</span>
								{:else}
									<span class="flex min-w-0 items-center gap-2.5">
										<UsageRowMark
											dim={list.dim}
											value={bar.key}
											label={bar.label}
											colour={marks.get(bar.label)}
										/>
										<UsageRowName dim={list.dim} value={bar.key} label={bar.label} />
									</span>
								{/if}
								<span class="shrink-0 tabular-nums">
									{formatCost(bar.costUsd)}
									<span class="inline-block w-12 text-right text-muted-foreground">
										{formatPct(bar.share)}
									</span>
								</span>
							</p>
							<div class="mt-1 h-1.5 overflow-hidden rounded-full bg-border" aria-hidden="true">
								<div
									class="h-full rounded-full {bar.key === COMPOSITION_REST_KEY
										? 'bg-series-other'
										: 'bg-primary'}"
									style:width="{bar.share * 100}%"
								></div>
							</div>
						</li>
					{/each}
				</ol>
			</section>
		{/each}
	</div>
{/if}
