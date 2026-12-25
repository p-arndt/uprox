<script lang="ts">
	import ConfirmDialog from '#lib/components/form/confirm-dialog.svelte';
	import Notice from '#lib/components/layout/notice.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { UnpricedSummary } from '#lib/server/cost-backfill.ts';
	import { unpricedTotal } from './unpriced';
	import { m } from '#lib/paraglide/messages.js';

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
</script>

<Notice
	tone="attention"
	title={m.models_unpriced_title({ count: total, shown: total.toLocaleString('en-US') })}
>
	<ul class="mt-2 max-w-xl" data-sveltekit-reset={false}>
		{#each shown as row (row.model)}
			<li class="flex min-h-8 items-center gap-4 pointer-coarse:min-h-11">
				<span class="min-w-0 flex-1 break-all">{row.model}</span>
				<span class="tabular-nums">{row.requests.toLocaleString('en-US')}</span>
				{#if canPrice}
					<span class="w-20 text-right">
						{#if row.priceable}
							<span class="text-muted-foreground">{m.models_price_set()}</span>
						{:else}
							<!-- eslint-disable svelte/no-navigation-without-resolve -- the page passes a resolved path -->
							<a
								href={priceHref(row.model)}
								aria-label={m.models_set_price_of({ model: row.model })}
								class="inline-flex min-h-6 items-center font-medium text-primary underline-offset-4 hover:underline pointer-coarse:min-h-11"
							>
								{m.models_set_price()}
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
			{m.models_show_more({ count: summary.models.length - shown.length })}
		</Button>
	{/if}
	{#snippet action()}
		{#if canPrice && summary.priceable > 0}
			<Button variant="outline" size="sm" class="border-edge" onclick={() => (confirming = true)}>
				{m.models_price_past({
					count: summary.priceable,
					shown: summary.priceable.toLocaleString('en-US')
				})}
			</Button>
		{/if}
	{/snippet}
</Notice>

<ConfirmDialog
	bind:open={confirming}
	title={m.models_price_past_title({
		count: summary.priceable,
		shown: summary.priceable.toLocaleString('en-US')
	})}
	description={m.models_price_past_adds({
		count: summary.priceable,
		shown: summary.priceable.toLocaleString('en-US')
	})}
	actionLabel={m.models_price_past_action()}
	action="?/priceRequests"
	danger={false}
	onDone={onpriced}
/>
