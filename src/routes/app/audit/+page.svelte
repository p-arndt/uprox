<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import { toast } from 'svelte-sonner';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import SearchInput from '#lib/components/form/search-input.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import {
		formatCount,
		formatDateTime,
		formatDuration,
		formatUsd,
		relativeTime
	} from '#lib/format.ts';
	import { actionIcon, isGatewayAction } from '#lib/events.ts';
	import { actionLabel } from '#lib/audit-view.ts';
	import {
		DEFAULT_RANGE,
		hasActiveFilters,
		requestsFilterParams,
		type RequestsFilter
	} from '#lib/features/requests/filter.ts';
	import {
		parseDenial,
		statusTone,
		tokenCount,
		TONE_DOT,
		TONE_TEXT,
		type StatusTone
	} from '#lib/features/requests/status.ts';
	import { scopeSearch } from '#lib/features/scope/scope.ts';
	import RequestVolumeChart from '#lib/features/requests/components/request-volume-chart.svelte';
	import UsageCell from '#lib/features/requests/components/usage-cell.svelte';
	import RequestDrawer from '#lib/features/requests/components/request-drawer.svelte';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import ScrollText from '@lucide/svelte/icons/scroll-text';
	import Search from '@lucide/svelte/icons/search';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import X from '@lucide/svelte/icons/x';

	let { data } = $props();

	type Entry = (typeof data.entries)[number];
	type Option = { value: string; label: string };

	const LIVE_INTERVAL_MS = 3_000;

	const statusOptions: Option[] = [
		{ value: 'all', label: 'All statuses' },
		{ value: '2xx', label: '2xx' },
		{ value: '4xx', label: '4xx' },
		{ value: '5xx', label: '5xx' },
		{ value: 'denied', label: 'Denied' }
	];
	const kindOptions: Option[] = [
		{ value: 'all', label: 'All events' },
		{ value: 'gateway', label: 'Gateway' },
		{ value: 'admin', label: 'Admin' }
	];
	const rangeOptions: Option[] = [
		{ value: 'all', label: 'All time' },
		{ value: '1h', label: 'Last hour' },
		{ value: '24h', label: 'Last 24 hours' },
		{ value: '7d', label: 'Last 7 days' },
		{ value: '30d', label: 'Last 30 days' }
	];
	const labelOf = (options: Option[], value: string) =>
		options.find((o) => o.value === value)?.label ?? '';

	// The filter lives in the URL and is applied by the server, so it covers the
	// whole log rather than only the rows already loaded.
	const filter = $derived(data.filter as RequestsFilter);
	const zoomed = $derived(Boolean(filter.from && filter.to));
	const hasFilters = $derived(hasActiveFilters(filter));
	const timeOptions = $derived(
		zoomed ? [...rangeOptions, { value: 'custom', label: 'Dragged range' }] : rangeOptions
	);
	const modelOptions = $derived<Option[]>([
		{ value: 'all', label: 'All models' },
		...data.facets.models.map((m) => ({ value: m, label: m }))
	]);
	const providerOptions = $derived<Option[]>([
		{ value: 'all', label: 'All providers' },
		...data.facets.providers.map((p) => ({ value: p, label: p }))
	]);
	const tokenOptions = $derived<Option[]>([
		{ value: 'all', label: 'All tokens' },
		...data.facets.tokens.map((t) => ({ value: t.id, label: t.name }))
	]);

	// Writable derived: the typed text runs ahead of the URL while debouncing,
	// and a navigation re-syncs it.
	let query = $derived(filter.q ?? '');

	// Filter changes keep the scope and the open drawer; the live flag and the
	// drawer id are page state, so they ride along in the URL too.
	function urlFor(next: RequestsFilter, extra: { live: boolean; req?: string | null }): string {
		const params = new SvelteURLSearchParams(scopeSearch(page.url.searchParams));
		for (const [key, value] of requestsFilterParams({ ...next, cursor: undefined })) {
			params.set(key, value);
		}
		if (extra.live) params.set('live', '1');
		if (extra.req) params.set('req', extra.req);
		const search = params.toString();
		return `/app/audit${search ? `?${search}` : ''}`;
	}

	function navigate(url: string, replaceState: boolean) {
		return goto(url as ResolvedPathname, { replaceState });
	}

	function applyFilter(patch: Partial<RequestsFilter>) {
		navigate(
			urlFor({ ...filter, ...patch, cursor: undefined }, { live: data.live, req: data.req }),
			true
		);
	}

	function setSelect(key: 'status' | 'kind' | 'range', value: string) {
		applyFilter({ [key]: value === 'all' ? undefined : value });
	}

	function setChoice(key: 'model' | 'provider' | 'token', value: string) {
		applyFilter({ [key]: value === 'all' ? undefined : value });
	}

	function setTime(value: string) {
		if (value === 'custom') return;
		applyFilter({ range: value as RequestsFilter['range'], from: undefined, to: undefined });
	}

	function setMinimum(key: 'minCostUsd' | 'minLatencyMs', raw: string) {
		const n = raw.trim() === '' ? undefined : Number(raw);
		applyFilter({ [key]: n !== undefined && Number.isFinite(n) && n >= 0 ? n : undefined });
	}

	let searchTimer: ReturnType<typeof setTimeout> | undefined;
	function setQuery(value: string) {
		query = value;
		clearTimeout(searchTimer);
		searchTimer = setTimeout(() => applyFilter({ q: value.trim() || undefined }), 300);
	}

	function clearFilters() {
		clearTimeout(searchTimer);
		navigate(urlFor({ range: DEFAULT_RANGE }, { live: data.live, req: data.req }), true);
	}

	function zoomTo(from: Date, to: Date) {
		applyFilter({ range: undefined, from: from.toISOString(), to: to.toISOString() });
	}

	function resetZoom() {
		applyFilter({ from: undefined, to: undefined, range: DEFAULT_RANGE });
	}

	function toggleLive() {
		navigate(urlFor(filter, { live: !data.live, req: data.req }), true);
	}

	function openRow(id: string) {
		return urlFor(filter, { live: data.live, req: id });
	}

	function closeDrawer() {
		navigate(urlFor(filter, { live: data.live }), true);
	}

	// Rows appended by "Load more" or the live poll. A new filter (new page data)
	// starts over, because the data prop replaces the whole list.
	let loaded = $derived({ entries: data.entries as Entry[], nextCursor: data.nextCursor });
	let loadingMore = $state(false);
	// ids that arrived in the latest live batch, so their rows animate in once
	let fresh = $state<string[]>([]);
	let polling = false;

	async function loadMore() {
		if (!loaded.nextCursor || loadingMore) return;
		loadingMore = true;
		try {
			const params = requestsFilterParams({ ...filter, cursor: loaded.nextCursor });
			const res = await fetch(`/app/audit/entries?${params}&${scopeSearch(page.url.searchParams)}`);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const next: { entries: Entry[]; nextCursor: string | null } = await res.json();
			loaded = { entries: [...loaded.entries, ...next.entries], nextCursor: next.nextCursor };
		} catch {
			toast.error('Could not load more events');
		} finally {
			loadingMore = false;
		}
	}

	// Live view: rows newer than the newest one shown. A failed poll is silent and
	// the next tick retries, so a dropped connection doesn't spam toasts.
	async function pollNew() {
		if (polling || document.hidden) return;
		polling = true;
		try {
			const params = requestsFilterParams({ ...filter, cursor: undefined });
			const newest = loaded.entries[0]?.id;
			if (newest) params.set('after', newest);
			const res = await fetch(`/app/audit/entries?${params}&${scopeSearch(page.url.searchParams)}`);
			if (!res.ok) return;
			const next: { entries: Entry[] } = await res.json();
			if (next.entries.length === 0) return;
			fresh = next.entries.map((e) => e.id);
			loaded = { entries: [...next.entries, ...loaded.entries], nextCursor: loaded.nextCursor };
			setTimeout(() => (fresh = []), 1200);
		} catch {
			// retried on the next tick
		} finally {
			polling = false;
		}
	}

	$effect(() => {
		if (!data.live) return;
		const timer = setInterval(pollNew, LIVE_INTERVAL_MS);
		return () => clearInterval(timer);
	});

	function reasonOf(e: Entry): string | null {
		return (e.status === 'deny' || e.status === 'error') && e.detail ? e.detail : null;
	}
</script>

{#snippet picker(
	ariaLabel: string,
	prefix: string,
	options: Option[],
	value: string,
	onpick: (value: string) => void,
	width: string
)}
	<Select.Root type="single" {value} onValueChange={onpick}>
		<Select.Trigger class="h-8 {width} text-xs" aria-label={ariaLabel}>
			<span class="text-muted-foreground">{prefix}</span>
			<span class="truncate">{labelOf(options, value)}</span>
		</Select.Trigger>
		<Select.Content>
			{#each options as o (o.value)}
				<Select.Item value={o.value} label={o.label}>{o.label}</Select.Item>
			{/each}
		</Select.Content>
	</Select.Root>
{/snippet}

{#snippet statusDot(e: Entry, tone: StatusTone)}
	<span
		class="flex items-center gap-1.5 mono-data whitespace-nowrap {TONE_TEXT[tone]}"
		title={e.status}
	>
		<span class="size-1.5 rounded-full {TONE_DOT[tone]}" aria-hidden="true"></span>
		{e.statusCode ?? e.status}
	</span>
{/snippet}

<PageShell width="default">
	<PageHeader
		title="Requests"
		description="Every gateway request and admin action, newest first."
	/>

	<RequestVolumeChart volume={data.volume} {zoomed} onZoom={zoomTo} onResetZoom={resetZoom} />

	<div class="flex flex-wrap items-center gap-2">
		<SearchInput
			bind:value={() => query, setQuery}
			placeholder="Search action, model, project, token, IP…"
			class="w-64"
		/>
		{@render picker(
			'Time range',
			'Time',
			timeOptions,
			zoomed ? 'custom' : (filter.range ?? 'all'),
			setTime,
			'w-40'
		)}
		{@render picker(
			'Status',
			'Status',
			statusOptions,
			filter.status ?? 'all',
			(v) => setSelect('status', v),
			'w-36'
		)}
		{@render picker(
			'Model',
			'Model',
			modelOptions,
			filter.model ?? 'all',
			(v) => setChoice('model', v),
			'w-44'
		)}
		{@render picker(
			'Provider',
			'Provider',
			providerOptions,
			filter.provider ?? 'all',
			(v) => setChoice('provider', v),
			'w-40'
		)}
		{@render picker(
			'Token',
			'Token',
			tokenOptions,
			filter.token ?? 'all',
			(v) => setChoice('token', v),
			'w-40'
		)}
		{@render picker(
			'Event kind',
			'Kind',
			kindOptions,
			filter.kind ?? 'all',
			(v) => setSelect('kind', v),
			'w-36'
		)}
		<label
			class="flex h-8 items-center gap-1.5 rounded-lg border bg-background px-2 text-xs text-muted-foreground"
		>
			Cost ≥
			<input
				type="number"
				min="0"
				step="0.001"
				aria-label="Minimum cost in USD"
				value={filter.minCostUsd ?? ''}
				onchange={(e) => setMinimum('minCostUsd', e.currentTarget.value)}
				class="w-16 bg-transparent mono-data text-foreground outline-none"
			/>
		</label>
		<label
			class="flex h-8 items-center gap-1.5 rounded-lg border bg-background px-2 text-xs text-muted-foreground"
		>
			Latency ≥
			<input
				type="number"
				min="0"
				step="50"
				aria-label="Minimum latency in milliseconds"
				value={filter.minLatencyMs ?? ''}
				onchange={(e) => setMinimum('minLatencyMs', e.currentTarget.value)}
				class="w-16 bg-transparent mono-data text-foreground outline-none"
			/>
		</label>
		{#if hasFilters}
			<Button variant="ghost" size="sm" onclick={clearFilters}>
				<X class="size-4" /> Clear
			</Button>
		{/if}
		<Button
			variant={data.live ? 'default' : 'outline'}
			size="sm"
			class="h-8 gap-1.5 rounded-lg"
			aria-pressed={data.live}
			onclick={toggleLive}
		>
			<span
				class="size-1.5 rounded-full {data.live ? 'bg-current' : 'bg-muted-foreground/50'}"
				aria-hidden="true"
			></span>
			Live
		</Button>
		<!-- No total: counting a large log on every filter change is expensive,
		     so the count marks a "+" when more rows exist instead of a number. -->
		<span class="ml-auto mono-data text-muted-foreground">
			{formatCount(loaded.entries.length)}{loaded.nextCursor ? '+' : ''}
			{loaded.entries.length === 1 && !loaded.nextCursor ? 'event' : 'events'}
		</span>
	</div>

	<!-- Desktop: the table. Mobile below collapses the same rows into cards. -->
	{#if loaded.entries.length > 0}
		<div class="hidden data-table md:block">
			<Table.Root>
				<Table.Header>
					<Table.Row class="hover:bg-transparent">
						<Table.Head>Time</Table.Head>
						<Table.Head>Status</Table.Head>
						<Table.Head>Request</Table.Head>
						<Table.Head>Project</Table.Head>
						<Table.Head>Token</Table.Head>
						<Table.Head>Model</Table.Head>
						<Table.Head data-numeric>Usage</Table.Head>
						<Table.Head data-numeric>Cost</Table.Head>
						<Table.Head data-numeric>Duration</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each loaded.entries as e (e.id)}
						{@const tone = statusTone(e)}
						{@const Icon = actionIcon(e.action)}
						{@const reason = reasonOf(e)}
						<Table.Row class={fresh.includes(e.id) ? 'row-enter' : ''}>
							<Table.Cell class="relative mono-data whitespace-nowrap text-muted-foreground">
								<!-- the link stretches over the row, so the whole row opens the drawer -->
								<a
									href={openRow(e.id)}
									class="after:absolute after:inset-0"
									title={formatDateTime(e.createdAt)}
									data-sveltekit-noscroll
								>
									{relativeTime(e.createdAt)}
								</a>
							</Table.Cell>
							<Table.Cell>{@render statusDot(e, tone)}</Table.Cell>
							<Table.Cell>
								<div class="flex max-w-80 min-w-0 flex-col gap-0.5">
									<span
										class="flex items-center gap-2 whitespace-nowrap"
										title={e.detail ? `${e.action}: ${e.detail}` : e.action}
									>
										<Icon class="size-3.5 shrink-0 text-muted-foreground" />
										<span class="font-medium">{actionLabel(e.action)}</span>
									</span>
									<!-- the reason is what makes a denial or error readable, so it is visible, not a tooltip -->
									{#if reason}
										<span class="ml-5.5 truncate text-xs text-muted-foreground" title={reason}
											>{reason}</span
										>
									{/if}
								</div>
							</Table.Cell>
							<Table.Cell class="text-muted-foreground">
								<span
									class="block max-w-44 truncate"
									title={e.projectName
										? `${e.projectName}${e.environmentName ? ` / ${e.environmentName}` : ''}`
										: undefined}
								>
									{e.projectName ?? '—'}{e.environmentName ? ` / ${e.environmentName}` : ''}
								</span>
							</Table.Cell>
							<Table.Cell class="whitespace-nowrap text-muted-foreground">
								{#if isGatewayAction(e.action) && e.tokenName}
									<span class="flex min-w-0 items-center gap-1.5" title={e.tokenName}>
										<KeyRound class="size-3.5 shrink-0" />
										<span class="max-w-36 truncate">{e.tokenName}</span>
									</span>
								{:else}
									<!-- Admin rows don't store who acted yet, and a member with
								     token rights can write them too, so don't guess a role. -->
									<span
										title={isGatewayAction(e.action)
											? 'No token recorded'
											: "The acting user isn't recorded for admin events"}>—</span
									>
								{/if}
							</Table.Cell>
							<Table.Cell class="mono-data text-muted-foreground">
								{#if e.model}
									<span
										class="block max-w-52 truncate"
										title={e.provider ? `${e.provider} · ${e.model}` : e.model}
									>
										{#if e.provider}<span class="text-muted-foreground/60">{e.provider}</span>
											<span class="text-muted-foreground/60">·</span>{/if}
										{e.model}
									</span>
								{:else}
									—
								{/if}
							</Table.Cell>
							<Table.Cell data-numeric class="text-muted-foreground">
								<UsageCell
									input={e.inputTokens}
									output={e.outputTokens}
									cached={e.providerCachedTokens}
									cacheWrite={e.cacheWriteTokens}
								/>
							</Table.Cell>
							<Table.Cell data-numeric class="text-muted-foreground">
								{e.costUsd ? formatUsd(e.costUsd) : '—'}
							</Table.Cell>
							<Table.Cell data-numeric class="text-muted-foreground">
								{formatDuration(e.latencyMs)}
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>{/if}

	<!-- Mobile: each row collapses into a card that opens the same drawer. -->
	{#if loaded.entries.length > 0}
		<ul class="space-y-2 md:hidden" aria-label="Requests">
			{#each loaded.entries as e (e.id)}
				{@const tone = statusTone(e)}
				{@const denial = e.status === 'deny' ? parseDenial(e.detail) : null}
				<li class={fresh.includes(e.id) ? 'row-enter' : ''}>
					<a href={openRow(e.id)} class="block tile p-3.5" data-sveltekit-noscroll>
						<div class="flex items-center justify-between gap-3">
							{@render statusDot(e, tone)}
							<span
								class="mono-data text-xs text-muted-foreground"
								title={formatDateTime(e.createdAt)}
							>
								{relativeTime(e.createdAt)}
							</span>
						</div>
						<div class="mt-1.5 truncate text-sm font-medium">{actionLabel(e.action)}</div>
						{#if denial || (e.status === 'error' && e.detail)}
							<div class="truncate text-xs text-muted-foreground">{e.detail}</div>
						{/if}
						<div
							class="mt-2 flex flex-wrap gap-x-3 gap-y-1 mono-data text-xs text-muted-foreground"
						>
							{#if e.model}<span class="truncate">{e.model}</span>{/if}
							<span>{tokenCount(e.inputTokens)} → {tokenCount(e.outputTokens)}</span>
							<span>{e.costUsd ? formatUsd(e.costUsd) : '—'}</span>
							<span>{formatDuration(e.latencyMs)}</span>
						</div>
						<div class="mt-1.5 truncate text-xs text-muted-foreground">
							{e.projectName ?? '—'}{e.environmentName ? ` / ${e.environmentName}` : ''}
							{#if e.tokenName}· {e.tokenName}{/if}
						</div>
					</a>
				</li>
			{/each}
		</ul>
	{/if}

	{#if loaded.entries.length === 0}
		{#if hasFilters}
			<EmptyState
				icon={Search}
				title="No matching requests"
				description="Nothing in this window matches the search or filters."
			>
				<Button variant="outline" size="sm" onclick={clearFilters}>Clear filters</Button>
			</EmptyState>
		{:else}
			<EmptyState
				icon={ScrollText}
				title="No requests in this window"
				description="Each gateway call lands here as it happens, with its decision and cost."
			>
				<Button href={resolve('app/connect')} size="sm">Connect a client</Button>
			</EmptyState>
		{/if}
	{/if}

	{#if loaded.nextCursor}
		<div class="flex justify-center">
			<Button variant="outline" onclick={loadMore} disabled={loadingMore}>
				{loadingMore ? 'Loading…' : 'Load more'}
			</Button>
		</div>
	{/if}
</PageShell>

<RequestDrawer entry={data.entry} requested={data.req !== null} onClose={closeDrawer} />

<style>
	/* Newly polled rows: a brief highlight that fades out. Motion is skipped for
	   users who ask for reduced motion, which keeps the highlight-free end state. */
	@media (prefers-reduced-motion: no-preference) {
		:global(tr.row-enter > td:first-child) {
			animation: row-arrive 900ms ease-out;
		}
		li.row-enter {
			animation: card-arrive 320ms ease-out;
		}
	}

	@keyframes row-arrive {
		from {
			background-color: color-mix(in oklch, var(--brand) 18%, transparent);
		}
		to {
			background-color: transparent;
		}
	}

	@keyframes card-arrive {
		from {
			opacity: 0;
			transform: translateY(-10px);
		}
		to {
			opacity: 1;
			transform: none;
		}
	}
</style>
