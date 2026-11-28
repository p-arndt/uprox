<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import AddModelDialog from '#lib/features/models/components/add-model-dialog.svelte';
	import UnpricedRequests from '#lib/features/models/components/unpriced-requests.svelte';
	import ModelsToolbar from './models-toolbar.svelte';
	import { longThresholdLabel } from '#lib/features/pricing/pricing.ts';
	import { formatContextWindow } from '#lib/features/models/context-windows.ts';
	import { formatCount, formatUsd } from '#lib/format.ts';
	import { ANY, OTHER_PROVIDER } from '#lib/features/models/catalog.ts';
	import Coins from '@lucide/svelte/icons/coins';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Plus from '@lucide/svelte/icons/plus';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Search from '@lucide/svelte/icons/search';

	let { data } = $props();

	let addOpen = $state(false);
	let refreshing = $state(false);
	// the model and provider the add dialog opens with; an unpriced row prefills its own
	let addDefaults = $state({ model: '', provider: '' });
	const isFiltered = $derived(
		data.filters.q !== '' ||
			data.filters.provider !== ANY ||
			data.filters.band !== ANY ||
			data.filters.used
	);
	// the add dialog preselects the provider when the list is filtered to one
	const addProvider = $derived(
		data.filters.provider !== ANY && data.filters.provider !== OTHER_PROVIDER
			? data.filters.provider
			: ''
	);

	function openAdd(model = '', provider = addProvider) {
		addDefaults = { model, provider };
		addOpen = true;
	}

	function detailHref(model: string, edit = false) {
		const href = resolve('/app/models/[model]', { model });
		return edit ? (`${href}?edit=1` as typeof href) : href;
	}
</script>

<PageShell width="default">
	<PageHeader
		title="Models"
		description="What each model costs per 1M tokens, which providers can serve it, and what this month's traffic spent on it."
	>
		{#snippet meta()}
			{data.total} models · {data.customCount} custom prices · {formatCount(data.monthRequests)} requests
			this month
		{/snippet}
		{#snippet action()}
			<div class="flex flex-wrap items-center gap-2">
				{#if data.canManage && data.priceSync}
					<form
						method="post"
						action="?/refresh"
						use:enhance={() => {
							refreshing = true;
							return async ({ result, update }) => {
								refreshing = false;
								if (result.type === 'success') {
									await update({ reset: false });
									toast.success(
										`Prices refreshed from LiteLLM (${result.data?.count ?? 0} models)`
									);
								} else if (result.type === 'failure') {
									toast.error(String(result.data?.message ?? 'Price refresh failed'));
								} else if (result.type === 'error') {
									toast.error(result.error?.message ?? 'Price refresh failed');
								}
							};
						}}
					>
						<Button
							type="submit"
							variant="outline"
							class="rounded-lg"
							disabled={refreshing}
							title="Fetch the latest default prices from LiteLLM now (otherwise daily)"
						>
							<RefreshCw class={['size-4', refreshing && 'animate-spin']} />
							{refreshing ? 'Refreshing…' : 'Refresh prices'}
						</Button>
					</form>
				{/if}
				{#if data.canManage}
					<Button class="rounded-lg" onclick={() => openAdd()}>
						<Plus class="size-4" />
						Add model
					</Button>
				{/if}
			</div>
		{/snippet}
	</PageHeader>

	{#if data.costBackfill}
		<UnpricedRequests unpriced={data.costBackfill} canManage={data.canManage} />
	{/if}

	{#if data.total === 0}
		<EmptyState
			icon={Coins}
			title="No models yet"
			description="Add a model to start tracking its cost."
		>
			{#if data.canManage}
				<Button class="rounded-lg" onclick={() => openAdd()}>
					<Plus class="size-4" />
					Add model
				</Button>
			{/if}
		</EmptyState>
	{:else}
		<ModelsToolbar
			filters={data.filters}
			providerOptions={data.providerOptions}
			total={data.total}
			shown={data.models.length}
		/>

		<div class="data-table">
			<Table.Root>
				<Table.Header>
					<Table.Row class="hover:bg-transparent">
						<Table.Head>Model</Table.Head>
						<Table.Head>Provider</Table.Head>
						<Table.Head data-numeric>Context</Table.Head>
						<Table.Head data-numeric>Input / 1M</Table.Head>
						<Table.Head data-numeric>Cached read / 1M</Table.Head>
						<Table.Head data-numeric>Output / 1M</Table.Head>
						<Table.Head data-numeric>Requests</Table.Head>
						<Table.Head data-numeric>Spend this month</Table.Head>
						<Table.Head>Key</Table.Head>
						<Table.Head class="w-12"><span class="sr-only">Actions</span></Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each data.models as m (m.model)}
						<Table.Row class="group relative">
							<Table.Cell>
								<!-- the link's ::after covers the whole row, so the row is clickable -->
								<a
									href={detailHref(m.model)}
									class="font-medium after:absolute after:inset-0 hover:underline"
								>
									{m.model}
								</a>
								<div class="flex items-center gap-1.5">
									{#if m.source === 'custom'}
										<span class="inline-flex items-center gap-1.5 text-xs text-foreground">
											<span class="size-1.5 rounded-full bg-brand-strong" aria-hidden="true"></span>
											Custom price
										</span>
									{/if}
									{#if m.longInputPerMtok !== null}
										<Badge
											variant="outline"
											class="h-4 px-1.5 text-[10px]"
											title="Requests from {longThresholdLabel(
												m.longMinPromptTokens
											)} prompt tokens bill the long-context card"
										>
											Long context
										</Badge>
									{/if}
								</div>
							</Table.Cell>
							<Table.Cell>
								<span
									class="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground"
								>
									{m.providerLabel}
								</span>
							</Table.Cell>
							<Table.Cell data-numeric class="text-muted-foreground">
								{formatContextWindow(m.contextWindow)}
							</Table.Cell>
							<Table.Cell data-numeric class="mono-data">{formatUsd(m.inputPerMtok)}</Table.Cell>
							<Table.Cell data-numeric class="mono-data">
								{#if m.cacheReadPerMtok !== null}
									{formatUsd(m.cacheReadPerMtok)}
								{:else}
									<span class="text-muted-foreground">auto</span>
								{/if}
							</Table.Cell>
							<Table.Cell data-numeric class="mono-data">{formatUsd(m.outputPerMtok)}</Table.Cell>
							<Table.Cell data-numeric class={m.requests === 0 ? 'text-muted-foreground' : ''}>
								{formatCount(m.requests)}
							</Table.Cell>
							<Table.Cell data-numeric class="mono-data text-muted-foreground">
								{formatUsd(m.spend)}
							</Table.Cell>
							<Table.Cell>
								{#if m.hasKey}
									<span class="inline-flex items-center gap-1.5 text-xs text-foreground">
										<span class="size-1.5 rounded-full bg-success" aria-hidden="true"></span>
										Key configured
									</span>
								{:else}
									<span class="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
										<span class="size-1.5 rounded-full bg-muted-foreground/40" aria-hidden="true"
										></span>
										No key
									</span>
								{/if}
							</Table.Cell>
							<Table.Cell class="w-12">
								<DropdownMenu.Root>
									<DropdownMenu.Trigger>
										{#snippet child({ props })}
											<Button
												{...props}
												variant="ghost"
												size="icon"
												class="relative z-10 size-8 text-muted-foreground opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:text-foreground data-[state=open]:opacity-100 pointer-coarse:opacity-100"
												aria-label={`Actions for model ${m.model}`}
											>
												<Ellipsis class="size-4" />
											</Button>
										{/snippet}
									</DropdownMenu.Trigger>
									<DropdownMenu.Content align="end" class="min-w-40">
										<DropdownMenu.Item onSelect={() => goto(detailHref(m.model))}>
											View details
										</DropdownMenu.Item>
										{#if data.canManage}
											<DropdownMenu.Item onSelect={() => goto(detailHref(m.model, true))}>
												<Pencil /> Edit price
											</DropdownMenu.Item>
										{/if}
									</DropdownMenu.Content>
								</DropdownMenu.Root>
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>

			{#if data.models.length === 0}
				<div class="flex flex-col items-center justify-center py-12">
					<Search class="size-6 text-muted-foreground" />
					<p class="mt-2 text-sm text-muted-foreground">
						{isFiltered ? 'No models match these filters.' : 'No models yet.'}
					</p>
				</div>
			{/if}
		</div>
	{/if}
</PageShell>

{#if data.unpriced.length > 0}
	<section class="mt-8 space-y-3" aria-labelledby="unpriced-heading">
		<div class="space-y-1">
			<h2 id="unpriced-heading" class="font-display text-lg display-type">Unpriced</h2>
			<p class="text-sm text-muted-foreground">
				Traffic this month that no price row covers. It has no cost until a price is added.
			</p>
		</div>
		<div class="data-table">
			<Table.Root>
				<Table.Header>
					<Table.Row class="hover:bg-transparent">
						<Table.Head>Model</Table.Head>
						<Table.Head>Provider</Table.Head>
						<Table.Head data-numeric>Requests</Table.Head>
						<Table.Head data-numeric>Spend this month</Table.Head>
						{#if data.canManage}
							<Table.Head class="w-32"><span class="sr-only">Actions</span></Table.Head>
						{/if}
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each data.unpriced as u (u.model)}
						<Table.Row>
							<Table.Cell class="font-medium">{u.model}</Table.Cell>
							<Table.Cell>
								<span
									class="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground"
								>
									{u.providerLabel}
								</span>
							</Table.Cell>
							<Table.Cell data-numeric class="mono-data">{formatCount(u.requests)}</Table.Cell>
							<Table.Cell data-numeric class="mono-data text-muted-foreground">
								{formatUsd(u.spend)}
							</Table.Cell>
							{#if data.canManage}
								<Table.Cell class="text-right">
									<Button
										variant="outline"
										size="sm"
										class="rounded-lg"
										aria-label={`Add price for ${u.model}`}
										onclick={() => openAdd(u.model, u.providerId ?? '')}
									>
										<Plus class="size-4" />
										Add price
									</Button>
								</Table.Cell>
							{/if}
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>
	</section>
{/if}

<AddModelDialog
	bind:open={addOpen}
	providers={data.providers}
	defaultProvider={addDefaults.provider}
	defaultModel={addDefaults.model}
/>
