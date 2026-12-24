<script lang="ts">
	import RelativeTime from '#lib/components/data/relative-time.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { rangePhrase, USAGE_RANGES, widerRanges } from '#lib/features/usage/range.ts';
	import type { UsageAnalysis } from '#lib/features/usage/types.ts';
	import type { UsageView } from '#lib/features/usage/view.svelte.ts';

	let { analysis, view }: { analysis: UsageAnalysis; view: UsageView } = $props();

	const wider = $derived(
		widerRanges(analysis.range).map((key) => ({
			key,
			label: USAGE_RANGES.find((r) => r.key === key)?.label.toLowerCase() ?? key
		}))
	);
</script>

<div class="py-6">
	<p class="text-base font-semibold">
		No requests {rangePhrase(analysis.range, view.rangeLabel)}{view.filtered
			? ' that match these filters'
			: ''}.
	</p>
	<p class="mt-1 text-muted-foreground">
		{#if analysis.lastRequestAt}
			Last request: <RelativeTime value={analysis.lastRequestAt} />.
		{:else}
			Usage appears here once an app sends a request.
		{/if}
	</p>
	{#if view.filtered || (analysis.lastRequestAt && wider.length)}
		<div class="mt-5 flex flex-wrap gap-2">
			{#if analysis.lastRequestAt}
				{#each wider as range (range.key)}
					<Button
						href={view.hrefWith({ range: range.key })}
						variant="outline"
						class="border-edge"
						data-sveltekit-reset={false}
						data-sveltekit-replacestate
					>
						Show {range.label}
					</Button>
				{/each}
			{/if}
			{#if view.filtered}
				<Button variant="ghost" onclick={() => view.setFilters([])}>Clear filters</Button>
			{/if}
		</div>
	{/if}
</div>
