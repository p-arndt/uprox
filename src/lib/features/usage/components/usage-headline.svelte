<script lang="ts">
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import DeltaPill from '#lib/components/data/delta-pill.svelte';
	import Sparkline from '#lib/components/data/sparkline.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import type { UsageTotals, UsageSeries } from '#lib/features/usage/types.ts';
	import { headlineCells } from '#lib/features/usage/headline.ts';

	// One summary tile with divided cells, not a grid of equal cards. Spend is the
	// figure the page is about, so it takes the widest cell and the largest
	// sparkline; the rest are read across as one horizontal scan.

	let {
		totals,
		prevTotals,
		comparison = 'ready',
		comparedWith,
		series
	}: {
		totals: UsageTotals;
		/** previous window; null while it streams in or when it failed */
		prevTotals: UsageTotals | null;
		comparison?: 'pending' | 'ready' | 'failed';
		/** the previous window's exact dates, for the "vs prev." tooltip */
		comparedWith: string;
		series: UsageSeries;
	} = $props();

	const cells = $derived(headlineCells(totals, prevTotals, series.points));

	// Column spans per cell, in units of the grid below. Two columns on phones
	// (Spend and Cache savings each take a row). Up to 2xl, Spend takes a full row
	// with a wide sparkline and the other three share the next one, so each keeps
	// room for value, delta and note; five units from 2xl, Spend taking two.
	const SPAN: Record<string, string> = {
		Spend: 'col-span-2 md:col-span-6 2xl:col-span-2',
		Requests: 'md:col-span-2 2xl:col-span-1',
		Tokens: 'md:col-span-2 2xl:col-span-1',
		'Cache savings': 'col-span-2 md:col-span-2 2xl:col-span-1'
	};
</script>

<!-- The cells sit on a 1px grid of --border, so the hairlines hold at every
     column count without per-cell border rules. -->
<div class="overflow-hidden tile">
	<div class="grid grid-cols-2 gap-px bg-border md:grid-cols-6 2xl:grid-cols-5">
		{#each cells as c (c.label)}
			<div
				class="flex min-w-0 flex-col gap-1.5 p-4 {SPAN[c.label] ?? ''} {c.alert
					? 'bg-[color-mix(in_oklch,var(--destructive)_5%,var(--card))]'
					: 'bg-card'}"
			>
				<p class="text-xs font-medium {c.alert ? 'text-destructive' : 'text-muted-foreground'}">
					{c.label}
				</p>
				<div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
					<p
						class="display-number leading-none {c.primary ? 'text-4xl' : 'text-2xl'} {c.alert
							? 'text-destructive'
							: ''}"
					>
						{c.value}
					</p>
					{#if c.delta !== undefined}
						<span class="inline-flex items-center gap-1.5 whitespace-nowrap">
							<DeltaPill value={c.delta} tone={c.tone ?? 'neutral'} />
							<Tooltip.Provider delayDuration={120}>
								<Tooltip.Root>
									<Tooltip.Trigger
										class="cursor-help text-xs whitespace-nowrap text-muted-foreground underline decoration-dotted underline-offset-2"
									>
										vs prev.
									</Tooltip.Trigger>
									<Tooltip.Content side="bottom">Compared with {comparedWith}</Tooltip.Content>
								</Tooltip.Root>
							</Tooltip.Provider>
						</span>
					{:else if c.compares && comparison === 'pending'}
						<Skeleton class="h-4 w-24 rounded-md" aria-hidden="true" />
					{:else if c.compares && comparison === 'failed'}
						<span class="text-xs whitespace-nowrap text-muted-foreground">
							Comparison unavailable
						</span>
					{/if}
				</div>
				<p class="mono-data leading-snug text-muted-foreground">{c.note}</p>
				<!-- the spacer keeps the sparkline baseline identical across cells
				     that carry no trend line -->
				<div class="mt-auto pt-1">
					{#if c.spark}
						<Sparkline values={c.spark} class={c.primary ? 'h-12' : 'h-7'} />
					{:else}
						<div class="h-7" aria-hidden="true"></div>
					{/if}
				</div>
			</div>
		{/each}
	</div>
</div>
