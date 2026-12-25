<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import type { ReadonlyURL } from '$app/state';
	import { tick, untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { goto, invalidate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { navigating, page } from '$app/state';
	import LoadMore from '#lib/components/data/load-more.svelte';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { appendPage, countNew, mergeFresh } from '#lib/features/requests/feed.ts';
	import { fetchRequestPage } from '#lib/features/requests/fetch-page.ts';
	import { startPolling } from '#lib/features/requests/poller.ts';
	import RequestDetail from '#lib/features/requests/request-detail.svelte';
	import RequestFilters from '#lib/features/requests/request-filters.svelte';
	import RequestList from '#lib/features/requests/request-list.svelte';
	import type { RequestEntry, RequestPage } from '#lib/features/requests/types.ts';
	import { latest } from '#lib/features/usage/view.svelte.ts';
	import { can } from '#lib/permissions.ts';
	import { requestFilterParams, type RequestFilter } from '#lib/request-view.ts';
	import X from '@lucide/svelte/icons/x';

	let { data } = $props();

	const LIVE_INTERVAL_MS = 3_000;
	const wide = new MediaQuery('min-width: 1024px', true);
	const id = $props.id();

	// Rows grow by "Load more" and by live updates; a new answer of the server starts over.
	// Every navigation replaces `data`; this passes on only a list that is really another one, or
	// opening a request would throw the added rows away.
	const served = $derived(data.list);
	let list = $derived<RequestPage>(served);
	let waiting = $derived.by<RequestPage | null>(() => {
		void served;
		return null;
	});
	let moreError = $derived.by<string | null>(() => {
		void served;
		return null;
	});
	let loadingMore = $state(false);
	let refreshing = $state(false);
	let stopped = $state(false);

	const filter = $derived(data.filter);
	const live = $derived(page.url.searchParams.get('live') === '1');
	const filtered = $derived(requestFilterParams(data.filter).size > 0);
	const news = $derived(waiting ? countNew(list, waiting) : 0);
	// Opening a request also navigates, but leaves the list as it is.
	const filtering = $derived(
		navigating.to?.route.id === '/app/requests' &&
			listParams(navigating.to.url) !== listParams(page.url)
	);

	function listParams(url: Pick<ReadonlyURL, 'searchParams'>): string {
		return [...url.searchParams]
			.filter(([key]) => key !== 'request' && key !== 'live')
			.sort()
			.join('&');
	}

	/* ---------- address ---------- */

	function href(change: { filter?: RequestFilter; request?: string | null; live?: boolean }) {
		const params = requestFilterParams(change.filter ?? data.filter);
		if (change.live ?? live) params.set('live', '1');
		const request = change.request === undefined ? data.requestId : change.request;
		if (request) params.set('request', request);
		return `${resolve('/app/requests')}${params.size ? `?${params}` : ''}`;
	}

	function go(change: Parameters<typeof href>[0], replace = true) {
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- href() resolves the path
		return goto(href(change), { replace, reset: false });
	}

	/* ---------- list ---------- */

	let listRoot = $state<HTMLElement>();

	/** Inserting rows would move what is being read. */
	function beingRead(): boolean {
		if (!listRoot) return false;
		return listRoot.getBoundingClientRect().top < 0 || listRoot.contains(document.activeElement);
	}

	$effect(() => {
		if (!live || stopped) return;
		const applied = filter;
		return startPolling({
			intervalMs: LIVE_INTERVAL_MS,
			onStopped: () => (stopped = true),
			run: async (signal) => {
				const fresh = await fetchRequestPage(applied, signal);
				if (signal.aborted || countNew(list, fresh) === 0) return;
				if (beingRead()) waiting = fresh;
				else {
					list = mergeFresh(list, fresh);
					waiting = null;
				}
			}
		});
	});

	function showWaiting() {
		if (!waiting) return;
		list = mergeFresh(list, waiting);
		waiting = null;
		if (listRoot && listRoot.getBoundingClientRect().top < 0) listRoot.scrollIntoView();
	}

	async function loadMore() {
		const shown = list;
		if (!shown.nextCursor || loadingMore) return;
		loadingMore = true;
		moreError = null;
		const server = served;
		try {
			const next = await fetchRequestPage({ ...data.filter, cursor: shown.nextCursor });
			// the filters may have changed meanwhile
			if (server === served) list = appendPage(list, next);
		} catch {
			if (server === served) moreError = m.requests_more_failed();
		} finally {
			loadingMore = false;
		}
	}

	async function refresh() {
		refreshing = true;
		await invalidate('requests:list');
		refreshing = false;
	}

	/* ---------- details ---------- */

	const detail = latest(() => data.detail ?? undefined);
	const rules = latest(() => data.rules ?? undefined);
	const entry = $derived.by<RequestEntry | null | undefined>(() => {
		const listed = list.entries.find((e) => e.requestId === data.requestId);
		return listed ?? detail.current?.value ?? (detail.current ? null : undefined);
	});
	const failed = $derived(!entry && detail.current?.failed === true);
	let panel = $state<HTMLElement>();

	async function close() {
		const was = data.requestId;
		await go({ request: null });
		await tick();
		listRoot?.querySelector<HTMLElement>(`a[data-request="${CSS.escape(was ?? '')}"]`)?.focus();
	}

	function onkeydown(event: KeyboardEvent) {
		// a menu or dialog that is open handles Escape itself
		if (event.key !== 'Escape' || !data.requestId || !wide.current || event.defaultPrevented)
			return;
		const target = event.target as HTMLElement;
		if (listRoot?.contains(target) || panel?.contains(target)) close();
	}

	const retryDetail = () => void invalidate('requests:detail');

	const canCreate = $derived(
		data.options.projects.length > 0 &&
			data.bindings.some((b) =>
				(['tokens.write.own', 'tokens.write.any'] as const).some((p) => can([b], p, b.scope))
			)
	);

	$effect(() => {
		// turning the switch off and on again is a new attempt
		if (!live) untrack(() => (stopped = false));
	});
</script>

<svelte:window {onkeydown} />
<svelte:head><title>{m.nav_requests()} · uprox</title></svelte:head>

{#snippet details()}
	<RequestDetail
		requestId={data.requestId ?? ''}
		{entry}
		rules={rules.current}
		{failed}
		heading={wide.current ? panelTitle : sheetTitle}
		onretry={retryDetail}
	/>
{/snippet}
{#snippet panelTitle(title: string)}
	<h2 class="text-base font-semibold">{title}</h2>
{/snippet}
{#snippet sheetTitle(title: string)}
	<Sheet.Title class="text-base font-semibold">{title}</Sheet.Title>
{/snippet}

<PageShell>
	<PageHeader title={m.nav_requests()}>
		{#snippet action()}
			<div class="flex min-h-9 items-center gap-2.5 pr-2">
				<Switch id="{id}-live" bind:checked={() => live, (on) => void go({ live: on })} />
				<Label for="{id}-live" class="font-normal">{m.requests_live()}</Label>
			</div>
			<Button
				variant="outline"
				class="border-edge"
				aria-disabled={refreshing}
				onclick={() => !refreshing && refresh()}
			>
				{refreshing ? m.requests_refreshing() : m.requests_refresh()}
			</Button>
		{/snippet}
	</PageHeader>

	<div class="grid gap-6">
		<RequestFilters
			filter={data.filter}
			options={data.options}
			showTeams={data.showTeams}
			showProjects={data.showProjects}
			onchange={(filter) => void go({ filter })}
		/>

		{#if stopped && live}
			<p class="flex flex-wrap items-center gap-3" role="status">
				{m.requests_live_stopped()}
				<Button variant="outline" size="sm" class="border-edge" onclick={() => (stopped = false)}>
					{m.requests_resume()}
				</Button>
			</p>
		{/if}

		<div
			class={data.requestId && wide.current
				? 'grid grid-cols-[minmax(0,1fr)_minmax(22rem,27rem)] items-start gap-x-8'
				: ''}
		>
			<div class="min-w-0">
				<!-- Takes no space, so the rows stay where they are when it appears. -->
				<div class="sticky top-(--shell-top) z-30 h-0" role="status">
					{#if news > 0}
						<Button
							size="sm"
							class="absolute top-0.5 left-1/2 -translate-x-1/2"
							onclick={showWaiting}
						>
							{m.requests_show_new({ count: news })}
						</Button>
					{/if}
				</div>
				<div bind:this={listRoot} class="scroll-mt-(--shell-top)">
					{#if list.entries.length}
						<RequestList
							rows={list.entries}
							showProjects={data.showProjects}
							busy={filtering || refreshing}
							selected={data.requestId}
							hrefFor={(e) => href({ request: e.requestId })}
							onmove={(e) => void go({ request: e.requestId })}
							onreopen={() => panel?.focus()}
						/>
						<LoadMore
							shown={list.entries.length}
							hasMore={list.nextCursor !== null}
							loading={loadingMore}
							error={moreError}
							unit={[m.requests_unit_request(), m.requests_unit_requests()]}
							onLoad={loadMore}
						/>
					{:else if filtered}
						<EmptyState title={m.requests_none_match()}>
							<Button variant="outline" class="border-edge" onclick={() => void go({ filter: {} })}>
								{m.requests_clear_filters()}
							</Button>
						</EmptyState>
					{:else}
						<EmptyState
							title={m.requests_empty_title()}
							description={m.requests_empty_description()}
						>
							{#if data.newestTokenId}
								<Button
									href="{resolve('/app/tokens/[id]', { id: data.newestTokenId })}?tab=connect"
									variant="outline"
									class="border-edge"
								>
									{m.requests_show_connect()}
								</Button>
							{:else if canCreate}
								<Button href="{resolve('/app/tokens')}?new=1">{m.requests_create_token()}</Button>
							{/if}
						</EmptyState>
					{/if}
				</div>
				<p class="mt-6 max-w-[72ch] text-xs text-muted-foreground">{m.requests_unlisted_note()}</p>
			</div>

			{#if data.requestId && wide.current}
				<aside
					bind:this={panel}
					tabindex="-1"
					aria-label={m.requests_details_label()}
					class="sticky top-[calc(var(--shell-top)+1rem)] max-h-[calc(100dvh-var(--shell-top)-2rem)] overflow-y-auto border-l py-1 pl-8 outline-none"
				>
					<Button
						variant="ghost"
						size="icon-sm"
						class="absolute top-0 right-0"
						aria-label={m.requests_close_details()}
						onclick={close}
					>
						<X />
					</Button>
					{@render details()}
				</aside>
				<p class="sr-only" role="status">
					{m.requests_details_beside()}
				</p>
			{/if}
		</div>
	</div>
</PageShell>

{#if !wide.current}
	<Sheet.Root open={!!data.requestId} onOpenChange={(open) => !open && close()}>
		<Sheet.Content class="w-full! max-w-none! overflow-y-auto px-4 pt-5 pb-10 sm:px-6">
			<Sheet.Description class="sr-only">{m.requests_details_sr()}</Sheet.Description>
			{@render details()}
		</Sheet.Content>
	</Sheet.Root>
{/if}
