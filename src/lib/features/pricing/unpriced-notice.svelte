<script lang="ts">
	import ConfirmDialog from '#lib/components/form/confirm-dialog.svelte';
	import Notice from '#lib/components/layout/notice.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { UnpricedSummary } from '#lib/server/cost-backfill.ts';
	import { requestCount, unpricedTotal } from './unpriced';

	let {
		summary,
		canPrice,
		priceHref,
		onpriced
	}: {
		summary: UnpricedSummary;
		canPrice: boolean;
		/** opens the price dialog for a model */
		priceHref: (model: string) => string;
		onpriced: () => void;
	} = $props();

	const SHOWN = 5;
	let confirming = $state(false);
	let expanded = $state(false);

	const total = $derived(unpricedTotal(summary));
	const shown = $derived(expanded ? summary.models : summary.models.slice(0, SHOWN));
	const priceable = $derived(requestCount(summary.priceable));
</script>

<Notice
	tone="attention"
	title="{requestCount(total)} {total === 1 ? 'has' : 'have'} no price. {total === 1
		? 'It is'
		: 'They are'} missing in costs and budgets."
>
	<ul class="mt-2 max-w-xl" data-sveltekit-reset={false}>
		{#each shown as m (m.model)}
			<li class="flex min-h-8 items-center gap-4 pointer-coarse:min-h-11">
				<span class="min-w-0 flex-1 font-mono break-all">{m.model}</span>
				<span class="tabular-nums">{m.requests.toLocaleString('en-US')}</span>
				{#if canPrice}
					<span class="w-20 text-right">
						{#if m.priceable}
							<span class="text-muted-foreground">Price set</span>
						{:else}
							<!-- eslint-disable svelte/no-navigation-without-resolve -- the page passes a resolved path -->
							<a
								href={priceHref(m.model)}
								aria-label="Set price of {m.model}"
								class="inline-flex min-h-6 items-center font-medium text-primary underline-offset-4 hover:underline pointer-coarse:min-h-11"
							>
								Set price
							</a>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
						{/if}
					</span>
				{/if}
			</li>
		{/each}
	</ul>
	{#if summary.models.length > shown.length}
		<Button variant="link" size="sm" class="px-0" onclick={() => (expanded = true)}>
			Show {summary.models.length - shown.length} more
		</Button>
	{/if}
	{#snippet action()}
		{#if canPrice && summary.priceable > 0}
			<Button variant="outline" size="sm" class="border-edge" onclick={() => (confirming = true)}>
				Price {summary.priceable.toLocaleString('en-US')} past {summary.priceable === 1
					? 'request'
					: 'requests'}
			</Button>
		{/if}
	{/snippet}
</Notice>

<ConfirmDialog
	bind:open={confirming}
	title="Price {priceable} from the past?"
	description="This adds {priceable} to spend and budgets, also to the current ones."
	actionLabel="Price past requests"
	action="?/priceRequests"
	danger={false}
	onDone={onpriced}
/>
