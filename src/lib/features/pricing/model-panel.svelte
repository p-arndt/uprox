<script lang="ts">
	import ModelMark from '#lib/components/brand/model-mark.svelte';
	import CopyButton from '#lib/components/data/copy-button.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { callableNames, type ModelRow } from './catalog';
	import { aroundSlot, SLOT } from '#lib/i18n.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { formatRate, longThreshold, rateDecimals, ratesOf } from './pricing';
	import RateValue from './rate-value.svelte';

	let {
		open,
		model,
		row,
		known,
		canPrice,
		onEdit,
		onReset,
		onClose,
		onClosed
	}: {
		open: boolean;
		/** as in the URL, which can name a model that does not exist */
		model: string;
		row: ModelRow | undefined;
		/** false while the gateway does not say what connections serve */
		known: boolean;
		canPrice: boolean;
		onEdit: () => void;
		onReset: () => void;
		onClose: () => void;
		/** the focus left the panel and needs a place */
		onClosed: () => void;
	} = $props();

	const price = $derived(row?.price ?? null);
	const standard = $derived(price && ratesOf(price, 'standard'));
	const long = $derived(price && ratesOf(price, 'long'));
	const inherited = $derived(price !== null && price.model !== row?.model.toLowerCase());
	const [inheritedBefore, inheritedAfter] = $derived(
		aroundSlot(m.models_uses_price_of({ link: SLOT }))
	);

	const lines = $derived(
		standard
			? [
					{ label: m.models_input(), standard: standard.input, long: long?.input ?? null },
					{ label: m.models_output(), standard: standard.output, long: long?.output ?? null },
					{
						label: m.models_cache_read(),
						standard: standard.cacheRead,
						long: long?.cacheRead ?? null
					},
					{
						label: m.models_cache_write(),
						standard: standard.cacheWrite,
						long: long?.cacheWrite ?? null
					}
				]
			: []
	);
	const most = (values: (number | null | undefined)[]) =>
		Math.max(2, ...values.map((v) => (v == null ? 0 : rateDecimals(v))));
	const decimals = $derived({
		standard: most([
			standard?.input,
			standard?.output,
			standard?.cacheRead.value,
			standard?.cacheWrite.value
		]),
		long: most([long?.input, long?.output, long?.cacheRead.value, long?.cacheWrite.value])
	});
</script>

<Sheet.Root {open} onOpenChange={(value) => !value && onClose()}>
	<Sheet.Content
		class="w-full overflow-y-auto data-[side=right]:w-full sm:max-w-md!"
		onCloseAutoFocus={(event) => {
			event.preventDefault();
			onClosed();
		}}
	>
		<Sheet.Header class="pr-16">
			<Sheet.Title class="flex min-w-0 items-center gap-2.5 text-base leading-6 font-semibold">
				<ModelMark model={row?.model ?? model} />
				<span class="min-w-0 break-all">{row?.model ?? model}</span>
			</Sheet.Title>
			<Sheet.Description class={row ? 'sr-only' : ''}>
				{row ? m.models_panel_description() : m.models_unknown_model()}
			</Sheet.Description>
		</Sheet.Header>
		{#if row}
			<div class="grid gap-8 px-6 pb-8">
				<section>
					<h3 class="font-semibold">{m.models_names_heading()}</h3>
					{#if row.servedBy.length}
						<ul class="mt-2 border-t">
							{#each callableNames(row) as name, i (name)}
								<li class="flex min-h-11 items-center gap-3 border-b py-1">
									<div class="min-w-0 flex-1">
										<p class="font-mono break-all">{name}</p>
										<p class="text-xs text-muted-foreground">
											{i === 0
												? row.servedBy.length > 1
													? m.models_uses_connection_priority({
															label: row.servedBy[0]?.label ?? ''
														})
													: m.models_uses_connection({ label: row.servedBy[0]?.label ?? '' })
												: m.models_always_uses({ label: row.servedBy[i - 1]?.label ?? '' })}
										</p>
									</div>
									<CopyButton text={name} label={m.models_copy({ name })} />
								</li>
							{/each}
						</ul>
					{:else}
						<p class="mt-1 text-muted-foreground">
							{known ? m.models_no_connection_lists() : m.models_gateway_unknown_serve()}
						</p>
					{/if}
				</section>

				<section>
					<h3 class="font-semibold">{m.models_price()}</h3>
					{#if price}
						<p class="mt-1 text-muted-foreground">
							{#if inherited}
								{inheritedBefore}<span class="font-mono break-all">
									{price.model}
								</span>{inheritedAfter}
							{:else if price.source === 'custom'}
								{m.models_custom_price()}
								{#if price.defaultInputPerMtok !== null && price.defaultOutputPerMtok !== null}
									{m.models_default_is({
										input: formatRate(price.defaultInputPerMtok),
										output: formatRate(price.defaultOutputPerMtok)
									})}
								{/if}
							{:else}
								{m.models_default_price()}
							{/if}
						</p>
						<table class="mt-3 w-full">
							<caption class="sr-only">{m.models_prices_caption()}</caption>
							<thead>
								<tr class="border-b align-bottom text-muted-foreground">
									<th scope="col" class="py-2 text-left font-normal">{m.models_usd_per_mtok()}</th>
									<th scope="col" class="py-2 pl-4 text-right font-normal">
										{m.models_standard()}
									</th>
									{#if long}
										<th scope="col" class="py-2 pl-4 text-right font-normal">
											{m.models_long_context()}
										</th>
									{/if}
								</tr>
							</thead>
							<tbody>
								{#each lines as line (line.label)}
									<tr class="border-b align-baseline">
										<th scope="row" class="py-2 text-left font-normal">{line.label}</th>
										<td class="py-2 pl-4 text-right">
											<RateValue rate={line.standard} decimals={decimals.standard} />
										</td>
										{#if long}
											<td class="py-2 pl-4 text-right">
												<RateValue rate={line.long} decimals={decimals.long} />
											</td>
										{/if}
									</tr>
								{/each}
							</tbody>
						</table>
						{#if long}
							<p class="mt-2 text-xs text-muted-foreground">
								{m.models_long_applies({
									threshold: longThreshold(price).toLocaleString('en-US')
								})}
							</p>
						{/if}
					{:else}
						<p class="mt-1 text-muted-foreground">
							{m.models_no_price_set()}
						</p>
					{/if}
				</section>

				{#if price?.maxOutputTokens}
					<section>
						<h3 class="font-semibold">{m.models_largest_answer()}</h3>
						<p class="mt-1 tabular-nums">
							{m.models_max_output({ count: price.maxOutputTokens.toLocaleString('en-US') })}
						</p>
					</section>
				{/if}

				{#if canPrice}
					<div class="flex flex-wrap gap-2">
						<Button onclick={onEdit}>
							{price && !inherited ? m.models_edit_price() : m.models_set_price()}
						</Button>
						{#if price?.id && !inherited}
							<Button variant="outline" onclick={onReset}>
								{price.defaultInputPerMtok === null
									? m.models_delete_price_action()
									: m.models_reset_default_action()}
							</Button>
						{/if}
					</div>
				{/if}
			</div>
		{/if}
	</Sheet.Content>
</Sheet.Root>
