<script lang="ts">
	import { goto, refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import RowMenu from '#lib/components/data/row-menu.svelte';
	import EntityDialog from '#lib/components/form/entity-dialog.svelte';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import Notice from '#lib/components/layout/notice.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import { actionProblem, postAction } from '#lib/features/connections/post-action.ts';
	import PriceForm from '#lib/features/pricing/price-form.svelte';
	import { can } from '#lib/permissions.ts';
	import AliasesTab from './aliases-tab.svelte';
	import ModelsTab from './models-tab.svelte';
	import { ALL_CLEARED, withParams } from './url';
	import { m } from '#lib/paraglide/messages.js';

	let { data } = $props();

	const params = $derived(page.url.searchParams);
	const tab = $derived(params.get('tab') === 'aliases' ? 'aliases' : 'models');
	const canPrice = $derived(can(data.bindings, 'prices.write'));
	const canConnect = $derived(can(data.bindings, 'connections.write'));

	let updating = $state(false);
	let updateProblem = $state<string | null>(null);
	/** the panel the price dialog was opened from, to return to it */
	let panelModel = $state<string | null>(null);

	const TAB_TRIGGER =
		'h-10 flex-none rounded-none px-0 group-data-[orientation=horizontal]/tabs:after:bottom-0';

	const hrefWith = (changes: Record<string, string | null>) =>
		`${resolve('/app/models')}${withParams(params, changes)}`;

	function set(changes: Record<string, string | null>) {
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- hrefWith resolves the path
		return goto(hrefWith(changes), { replace: true, reset: false });
	}

	function editPrice(model: string) {
		panelModel = model;
		void set({ model: null, price: model });
	}

	function closePrice() {
		const back = panelModel;
		panelModel = null;
		void set({ price: null, model: back });
	}

	async function onpriced(model: string) {
		const back = panelModel;
		panelModel = null;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- hrefWith resolves the path
		await goto(hrefWith({ price: null, model: back }), {
			replace: true,
			reset: false,
			refreshAll: true
		});
		if (!back) toast(m.models_price_saved({ model }));
	}

	async function updatePrices() {
		if (updating) return;
		updating = true;
		updateProblem = null;
		const result = await postAction(`${resolve('/app/models')}?/updatePrices`, {});
		updating = false;
		if (result.type !== 'success') {
			updateProblem = actionProblem(result).message;
			return;
		}
		const count = Number(result.data?.count ?? 0);
		await refreshAll();
		toast(m.models_prices_updated({ count, shown: count.toLocaleString('en-US') }));
	}
</script>

<svelte:head><title>{m.models_page_title()}</title></svelte:head>

<PageShell>
	<PageHeader title={m.nav_models()}>
		{#snippet action()}
			{#if tab === 'aliases'}
				{#if canConnect && data.aliases.length}
					<Button onclick={() => set({ new: '1' })}>{m.models_new_alias()}</Button>
				{/if}
			{:else if canPrice}
				<Button onclick={() => set({ price: '' })}>{m.models_set_price()}</Button>
				{#if data.priceSync}
					<RowMenu
						name={m.models_menu_name()}
						actions={[{ label: m.models_update_prices(), onSelect: () => void updatePrices() }]}
					/>
				{/if}
			{/if}
		{/snippet}
	</PageHeader>

	{#if updating}
		<p role="status" class="text-muted-foreground">{m.models_updating()}</p>
	{:else if updateProblem}
		<Notice tone="alarm" title={updateProblem} />
	{/if}

	<Tabs.Root
		value={tab}
		onValueChange={(value) => set({ ...ALL_CLEARED, tab: value === 'aliases' ? value : null })}
		class="-mt-4 block min-w-0"
	>
		<Tabs.List variant="line" class="h-10! w-full justify-start gap-6 border-b p-0">
			<Tabs.Trigger value="models" class={TAB_TRIGGER}>{m.nav_models()}</Tabs.Trigger>
			<Tabs.Trigger value="aliases" class={TAB_TRIGGER}>{m.models_tab_aliases()}</Tabs.Trigger>
		</Tabs.List>
		<Tabs.Content value="models" class="pt-6">
			<ModelsTab {data} {canPrice} {canConnect} {hrefWith} {set} onEditPrice={editPrice} />
		</Tabs.Content>
		<Tabs.Content value="aliases" class="pt-6">
			<AliasesTab {data} {canConnect} {set} />
		</Tabs.Content>
	</Tabs.Root>
</PageShell>

<EntityDialog
	open={canPrice && params.has('price')}
	onClose={closePrice}
	title={params.get('price')
		? m.models_price_title({ model: params.get('price') ?? '' })
		: m.models_set_price()}
	class="sm:max-w-lg"
>
	{#key params.get('price')}
		<PriceForm
			model={params.get('price') ?? ''}
			prices={data.prices}
			models={data.rows.map((row) => row.model)}
			providers={data.providers}
			onsaved={onpriced}
			oncancel={closePrice}
		/>
	{/key}
</EntityDialog>
