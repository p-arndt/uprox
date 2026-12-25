<script lang="ts">
	import { onDestroy } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import ConfirmDialog from '#lib/components/form/confirm-dialog.svelte';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import Notice from '#lib/components/layout/notice.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import {
		defaultDir,
		parseModelView,
		SORT_KEYS,
		visibleModels,
		type ModelRow
	} from '#lib/features/pricing/catalog.ts';
	import ModelFilters from '#lib/features/pricing/model-filters.svelte';
	import ModelPanel from '#lib/features/pricing/model-panel.svelte';
	import ModelTable from '#lib/features/pricing/model-table.svelte';
	import { formatRate, priceAfterReset } from '#lib/features/pricing/pricing.ts';
	import UnpricedNotice from '#lib/features/pricing/unpriced-notice.svelte';
	import type { PageData } from './$types';
	import { m } from '#lib/paraglide/messages.js';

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
			onpriced={() => toast(m.models_past_priced())}
		/>
	{/if}

	{#if data.connections.length === 0}
		<Notice title={m.models_none_connected()}>
			{m.models_list_explainer()}
			{#snippet action()}
				{#if canConnect}
					<Button variant="outline" size="sm" class="border-edge" href={connectHref}>
						{m.nav_connect_provider()}
					</Button>
				{/if}
			{/snippet}
		</Notice>
	{:else if !known}
		<Notice title={m.models_gateway_unknown()}>
			{data.gatewayProblem}
			{#snippet action()}
				<Button variant="outline" size="sm" class="border-edge" onclick={() => void refreshAll()}>
					{m.connections_try_again()}
				</Button>
			{/snippet}
		</Notice>
	{/if}

	<div class="grid gap-3">
		<ModelFilters {view} {providers} showUnavailable={known} onchange={change} />
		<p class="text-muted-foreground" role="status">
			{m.models_count_line({ count: rows.length, shown: rows.length.toLocaleString('en-US') })}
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
						title={m.models_none_listed()}
						description={m.models_none_listed_description()}
					>
						<Button variant="outline" onclick={() => set({ show: 'all' })}>
							{m.models_show_all_known()}
						</Button>
					</EmptyState>
				{:else}
					<EmptyState title={m.models_nothing_matches()}>
						<Button
							variant="outline"
							onclick={() => change({ q: '', provider: '', show: '', card: '' })}
						>
							{m.models_clear_filters()}
						</Button>
					</EmptyState>
				{/if}
			{/snippet}
		</ModelTable>
		{#if rows.length > limit}
			<Button variant="outline" size="sm" class="mt-3" onclick={() => (limit += PAGE)}>
				{m.models_show_more({ count: Math.min(PAGE, rows.length - limit) })}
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
	title={hasDefault
		? m.models_reset_price_title({ model: resetting?.model ?? '' })
		: m.models_delete_price_title({ model: resetting?.model ?? '' })}
	description={next
		? hasDefault
			? m.models_new_default_price({
					input: formatRate(next.input),
					output: formatRate(next.output)
				})
			: m.models_new_price_of({
					from: next.from,
					input: formatRate(next.input),
					output: formatRate(next.output)
				})
		: m.models_no_price_after()}
	actionLabel={hasDefault ? m.models_reset_price() : m.models_delete_price()}
	action="?/resetPrice"
>
	{#snippet fields()}<input type="hidden" name="id" value={resetting?.price?.id ?? ''} />{/snippet}
</ConfirmDialog>
