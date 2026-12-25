<script lang="ts">
	import RelativeTime from '#lib/components/data/relative-time.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { aroundSlot, SLOT } from '#lib/i18n.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { rangePhrase, showRangeLabel, widerRanges } from '#lib/features/usage/range.ts';
	import type { UsageAnalysis } from '#lib/features/usage/types.ts';
	import type { UsageView } from '#lib/features/usage/view.svelte.ts';

	let { analysis, view }: { analysis: UsageAnalysis; view: UsageView } = $props();

	const wider = $derived(
		widerRanges(analysis.range).map((key) => ({ key, label: showRangeLabel(key) }))
	);
	const phrase = $derived(rangePhrase(analysis.range, view.rangeLabel));
	const [lastBefore, lastAfter] = $derived(aroundSlot(m.usage_last_request({ time: SLOT })));
</script>

<div class="py-6">
	<p class="text-base font-semibold">
		{view.filtered
			? m.usage_no_requests_in_filtered({ range: phrase })
			: m.usage_no_requests_in({ range: phrase })}
	</p>
	<p class="mt-1 text-muted-foreground">
		{#if analysis.lastRequestAt}
			{lastBefore}<RelativeTime value={analysis.lastRequestAt} />{lastAfter}
		{:else}
			{m.usage_appears_here()}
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
						{range.label}
					</Button>
				{/each}
			{/if}
			{#if view.filtered}
				<Button variant="ghost" onclick={() => view.setFilters([])}>
					{m.usage_clear_filters()}
				</Button>
			{/if}
		</div>
	{/if}
</div>
