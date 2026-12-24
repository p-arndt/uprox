<script lang="ts">
	import { onDestroy } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import ConfirmDialog from '$lib/components/form/confirm-dialog.svelte';
	import EmptyState from '$lib/components/layout/empty-state.svelte';
	import Notice from '$lib/components/layout/notice.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import {
		defaultDir,
		parseModelView,
		SORT_KEYS,
		visibleModels,
		type ModelRow
	} from '$lib/features/pricing/catalog';
	import ModelFilters from '$lib/features/pricing/model-filters.svelte';
	import ModelPanel from '$lib/features/pricing/model-panel.svelte';
	import ModelTable from '$lib/features/pricing/model-table.svelte';
	import { formatRate, priceAfterReset } from '$lib/features/pricing/pricing';
	import UnpricedNotice from '$lib/features/pricing/unpriced-notice.svelte';
	import type { PageData } from './$types';

	let {
		data,
		canPrice,
		canConnect,
		hrefWith,
		set,
		onEditPrice
	}: {
		data: PageData;
		canPrice: boolean;
		canConnect: boolean;
		hrefWith: (changes: Record<string, string | null>) => string;
		set: (changes: Record<string, string | null>) => unknown;
		onEditPrice: (model: string) => void;
	} = $props();

	const PAGE = 100;
	const connectHref = `${resolve('/app/connections')}?new=1`;

	const params = $derived(page.url.searchParams);
	const known = $derived(data.listed !== null && data.connections.length > 0);
	const parsed = $derived(parseModelView(params));
	// typing shows at once; the URL follows when it pauses
	let typed = $state<string | null>(null);
	let timer: ReturnType<typeof setTimeout> | undefined;
	const view = $derived({ ...parsed, q: typed ?? parsed.q });
	const rows = $derived(visibleModels(data.rows, { ...view, all: view.all || !known }));
	let limit = $state(PAGE);

	const providers = $derived.by(() => {
		const used = new Set(data.rows.flatMap((row) => row.providers));
		return data.providers.filter((p) => used.has(p.id));
	});

	// Kept while the panel and the dialog fade out.
	let panel = $state({ model: '', row: undefined as ModelRow | undefined });
	$effect.pre(() => {
		const model = params.get('model');
		if (model !== null) panel = { model, row: data.rows.find((row) => row.model === model) };
	});

	let resetting = $state<ModelRow | null>(null);
	let confirming = $state(false);
	const next = $derived(resetting?.price ? priceAfterReset(data.prices, resetting.price) : null);
	const hasDefault = $derived(resetting?.price?.defaultInputPerMtok != null);

	function change(changes: Record<string, string>) {
		clearTimeout(timer);
		limit = PAGE;
		const cleaned = Object.fromEntries(
			Object.entries(changes).map(([name, value]) => [name, value || null])
		);
		if (!('q' in changes) || Object.keys(changes).length > 1) {
			if ('q' in changes) typed = null;
			else if (typed !== null) cleaned.q = typed || null;
			typed = null;
			void set(cleaned);
			return;
		}
		typed = changes.q ?? '';
		timer = setTimeout(async () => {
			await set(cleaned);
			// more may have been typed in the meantime
			if (typed === (changes.q ?? '')) typed = null;
		}, 250);
	}
	onDestroy(() => clearTimeout(timer));

	function sort(key: string) {
		const column = SORT_KEYS.find((k) => k === key);
		if (!column) return;
		const flipped = view.dir === 'asc' ? 'desc' : 'asc';
		set({ sort: column, dir: column === view.sort ? flipped : defaultDir(column) });
	}

	/** The panel can close after a detour through a dialog, so its opener is long gone. */
	function focusRow() {
		if (confirming || params.has('price')) return;
		document.querySelector<HTMLElement>(`[data-model="${CSS.escape(panel.model)}"]`)?.focus();
	}

	function closeReset(open: boolean) {
		if (open) return;
		confirming = false;
		if (resetting) set({ model: resetting.model });
	}
</script>

<div class="grid gap-6">
	{#if data.unpriced.models.length}
		<UnpricedNotice
			summary={data.unpriced}
			{canPrice}
			priceHref={(model) => hrefWith({ price: model })}
			onpriced={() => toast('Past requests priced')}
		/>
	{/if}

	{#if data.connections.length === 0}
		<Notice title="No provider is connected yet.">
			The list shows every model with a known price.
			{#snippet action()}
				{#if canConnect}
					<Button variant="outline" size="sm" class="border-edge" href={connectHref}>
						Connect a provider
					</Button>
				{/if}
			{/snippet}
		</Notice>
	{:else if !known}
		<Notice title="The gateway is not answering, so it is unknown which models are available.">
			{data.gatewayProblem}
			{#snippet action()}
				<Button
					variant="outline"
					size="sm"
					class="border-edge"
					onclick={() => void invalidateAll()}
				>
					Try again
				</Button>
			{/snippet}
		</Notice>
	{/if}

	<div class="grid gap-3">
		<ModelFilters {view} {providers} showUnavailable={known} onchange={change} />
		<p class="text-muted-foreground" role="status">
			{rows.length.toLocaleString('en-US')}
			{rows.length === 1 ? 'model' : 'models'}, prices in USD per 1M tokens
		</p>
	</div>

	<div>
		<ModelTable
			rows={rows.slice(0, limit)}
			{view}
			known={known || data.connections.length === 0}
			hrefFor={(model) => hrefWith({ model })}
			onSort={sort}
		>
			{#snippet empty()}
				{#if known && !view.all && !data.rows.some((row) => row.servedBy.length)}
					<EmptyState
						title="No connection has listed its models yet"
						description="The gateway asks every provider for its models. This can take a few seconds after connecting."
					>
						<Button variant="outline" onclick={() => set({ show: 'all' })}>Show all known</Button>
					</EmptyState>
				{:else}
					<EmptyState title="Nothing matches these filters.">
						<Button
							variant="outline"
							onclick={() => change({ q: '', provider: '', show: '', card: '' })}
						>
							Clear filters
						</Button>
					</EmptyState>
				{/if}
			{/snippet}
		</ModelTable>
		{#if rows.length > limit}
			<Button variant="outline" size="sm" class="mt-3" onclick={() => (limit += PAGE)}>
				Show {Math.min(PAGE, rows.length - limit)} more
			</Button>
		{/if}
	</div>
</div>

<ModelPanel
	open={params.has('model')}
	model={panel.model}
	row={panel.row}
	known={known || data.connections.length === 0}
	{canPrice}
	onEdit={() => onEditPrice(panel.model)}
	onReset={() => {
		resetting = panel.row ?? null;
		set({ model: null });
		confirming = true;
	}}
	onClose={() => set({ model: null })}
	onClosed={focusRow}
/>

<ConfirmDialog
	bind:open={() => confirming, closeReset}
	title="{hasDefault ? 'Reset' : 'Delete'} the price of {resetting?.model ?? ''}?"
	description={next
		? `New requests use the ${hasDefault ? 'default' : `price of ${next.from}`}: ${formatRate(next.input)} in, ${formatRate(next.output)} out. Past costs don't change.`
		: "New requests have no price, so they don't count towards costs and budgets. Past costs don't change."}
	actionLabel={hasDefault ? 'Reset price' : 'Delete price'}
	action="?/resetPrice"
>
	{#snippet fields()}<input type="hidden" name="id" value={resetting?.price?.id ?? ''} />{/snippet}
</ConfirmDialog>
