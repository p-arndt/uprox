<script lang="ts">
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import { navigating, page } from '$app/state';
	import { resolve } from '$app/paths';
	import SearchInput from '#lib/components/form/search-input.svelte';
	import SelectField from '#lib/components/form/select-field.svelte';
	import LoadMore from '#lib/components/data/load-more.svelte';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { aroundSlot, SLOT } from '#lib/i18n.ts';
	import { isFiltered, rangeOptions, typeOptions } from '#lib/features/audit/audit-filter.ts';
	import type { AuditItem, AuditPage } from '#lib/features/audit/audit-page.server.ts';
	import AuditTable from '#lib/features/audit/audit-table.svelte';
	import { setParams } from '#lib/features/shell/url-params.ts';
	import { can } from '#lib/permissions.ts';

	let { data } = $props();

	const requestsNote = aroundSlot(m.audit_requests_note({ link: SLOT }));

	// Pages appended by "Load more"; new page data starts over.
	let loaded = $derived<AuditPage>({ items: data.items, nextCursor: data.nextCursor });
	let loadingMore = $state(false);
	let loadError = $state<string | null>(null);
	const filtered = $derived(isFiltered(data.view));
	const filtering = $derived(navigating.to?.route.id === '/app/settings/audit');

	// Typing runs ahead of the address; a navigation brings the two together again.
	let query = $derived(data.view.q);
	let timer: ReturnType<typeof setTimeout> | undefined;
	function search(value: string) {
		query = value;
		clearTimeout(timer);
		timer = setTimeout(() => setParams({ q: value.trim() || null }), 300);
	}

	function clear() {
		clearTimeout(timer);
		setParams({ q: null, type: null, range: null });
	}

	async function loadMore() {
		const from = data.items;
		loadingMore = true;
		loadError = null;
		try {
			const params = new SvelteURLSearchParams(page.url.searchParams.toString());
			params.set('cursor', loaded.nextCursor ?? '');
			const res = await fetch(`${resolve('/app/settings/audit/entries')}?${params}`);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const next: AuditPage = await res.json();
			// the filter may have changed while this page was on its way
			if (from !== data.items) return;
			const items: AuditItem[] = [...loaded.items, ...next.items];
			loaded = { items, nextCursor: next.nextCursor };
		} catch {
			loadError = m.audit_load_error();
		} finally {
			loadingMore = false;
		}
	}
</script>

<svelte:head><title>{m.nav_audit_log()} · uprox</title></svelte:head>

{#if loaded.items.length === 0 && !filtered}
	<EmptyState title={m.audit_empty()} />
{:else}
	<div>
		<div class="mb-4 flex flex-wrap items-center gap-2">
			<SearchInput
				bind:value={() => query, search}
				label={m.audit_search_label()}
				placeholder={m.audit_search_placeholder()}
				class="w-full sm:w-72"
			/>
			<SelectField
				aria-label={m.audit_filter_type()}
				value={data.view.type}
				options={typeOptions(data.showTeams)}
				placeholder={m.audit_all_types()}
				onValueChange={(type) => setParams({ type: type || null })}
				class="toolbar-control min-w-0 flex-1 sm:w-auto sm:flex-none"
			/>
			<SelectField
				aria-label={m.audit_filter_range()}
				value={data.view.range}
				options={rangeOptions()}
				placeholder={m.audit_range_any()}
				onValueChange={(range) => setParams({ range: range || null })}
				class="toolbar-control min-w-0 flex-1 sm:w-auto sm:flex-none"
			/>
			{#if filtered}<Button variant="ghost" onclick={clear}>{m.audit_clear_filters()}</Button>{/if}
		</div>
		{#if loaded.items.length === 0}
			<EmptyState title={m.audit_no_match()}>
				<Button variant="outline" onclick={clear}>
					{m.audit_clear_filters()}
				</Button>
			</EmptyState>
		{:else}
			<AuditTable items={loaded.items} loading={filtering} />
			<LoadMore
				shown={loaded.items.length}
				hasMore={loaded.nextCursor !== null}
				loading={loadingMore}
				unit={[m.audit_unit_entry(), m.audit_unit_entries()]}
				error={loadError}
				onLoad={loadMore}
			/>
		{/if}
	</div>
{/if}
<p class="text-muted-foreground">
	{#if can(data.bindings, 'requests.read') || data.bindings.some( (b) => b.permissions.includes('requests.read') )}
		{requestsNote[0]}<a
			href={resolve('/app/requests')}
			class="text-primary underline underline-offset-2"
		>
			{m.nav_requests()}
		</a>{requestsNote[1]}
	{:else}
		{m.audit_requests_note({ link: m.nav_requests() })}
	{/if}
</p>
