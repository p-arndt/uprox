<script lang="ts">
	import ModelMark from '#lib/components/brand/model-mark.svelte';
	import CopyButton from '#lib/components/data/copy-button.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { callableNames, type ModelRow } from './catalog';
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

	const lines = $derived(
		standard
			? [
					{ label: 'Input', standard: standard.input, long: long?.input ?? null },
					{ label: 'Output', standard: standard.output, long: long?.output ?? null },
					{ label: 'Cache read', standard: standard.cacheRead, long: long?.cacheRead ?? null },
					{ label: 'Cache write', standard: standard.cacheWrite, long: long?.cacheWrite ?? null }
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
				<span class="min-w-0 font-mono break-all">{row?.model ?? model}</span>
			</Sheet.Title>
			<Sheet.Description class={row ? 'sr-only' : ''}>
				{row ? 'Names, connections and prices' : 'This model is not known.'}
			</Sheet.Description>
		</Sheet.Header>
		{#if row}
			<div class="grid gap-8 px-6 pb-8">
				<section>
					<h3 class="font-semibold">Names to call it by</h3>
					{#if row.servedBy.length}
						<ul class="mt-2 border-t">
							{#each callableNames(row) as name, i (name)}
								<li class="flex min-h-11 items-center gap-3 border-b py-1">
									<div class="min-w-0 flex-1">
										<p class="font-mono break-all">{name}</p>
										<p class="text-xs text-muted-foreground">
											{i === 0
												? `Uses ${row.servedBy[0]?.label}${row.servedBy.length > 1 ? ', the highest priority' : ''}`
												: `Always uses ${row.servedBy[i - 1]?.label}`}
										</p>
									</div>
									<CopyButton text={name} label="Copy {name}" />
								</li>
							{/each}
						</ul>
					{:else}
						<p class="mt-1 text-muted-foreground">
							{known
								? 'No connection lists this model.'
								: 'The gateway is not answering, so it is unknown which connections serve this model.'}
						</p>
					{/if}
				</section>

				<section>
					<h3 class="font-semibold">Price</h3>
					{#if price}
						<p class="mt-1 text-muted-foreground">
							{#if inherited}
								Uses the price of <span class="font-mono break-all">{price.model}</span>.
							{:else if price.source === 'custom'}
								Custom price.
								{#if price.defaultInputPerMtok !== null && price.defaultOutputPerMtok !== null}
									The default is {formatRate(price.defaultInputPerMtok)} in, {formatRate(
										price.defaultOutputPerMtok
									)} out.
								{/if}
							{:else}
								Default price.
							{/if}
						</p>
						<table class="mt-3 w-full">
							<caption class="sr-only">Prices in USD per 1M tokens</caption>
							<thead>
								<tr class="border-b align-bottom text-muted-foreground">
									<th scope="col" class="py-2 text-left font-normal">USD per 1M tokens</th>
									<th scope="col" class="py-2 pl-4 text-right font-normal">Standard</th>
									{#if long}
										<th scope="col" class="py-2 pl-4 text-right font-normal">Long context</th>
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
								Long-context prices apply to the whole request from {longThreshold(
									price
								).toLocaleString('en-US')} input tokens.
							</p>
						{/if}
					{:else}
						<p class="mt-1 text-muted-foreground">
							No price is set, so requests don't count towards costs and budgets.
						</p>
					{/if}
				</section>

				{#if price?.maxOutputTokens}
					<section>
						<h3 class="font-semibold">Largest answer</h3>
						<p class="mt-1 tabular-nums">
							{price.maxOutputTokens.toLocaleString('en-US')} tokens
						</p>
					</section>
				{/if}

				{#if canPrice}
					<div class="flex flex-wrap gap-2">
						<Button onclick={onEdit}>{price && !inherited ? 'Edit price' : 'Set price'}</Button>
						{#if price?.id && !inherited}
							<Button variant="outline" onclick={onReset}>
								{price.defaultInputPerMtok === null ? 'Delete price…' : 'Reset to default…'}
							</Button>
						{/if}
					</div>
				{/if}
			</div>
		{/if}
	</Sheet.Content>
</Sheet.Root>
