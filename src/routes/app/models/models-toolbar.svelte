<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import Search from '@lucide/svelte/icons/search';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import {
		ANY,
		PRICE_BANDS,
		PRICE_BAND_LABELS,
		searchWith,
		type CatalogFilters,
		type ProviderOption
	} from '#lib/features/models/catalog.ts';

	// One row of controls above the table. Each control writes its state to the
	// URL, so the list is shareable and Back walks the filter history.

	let {
		filters,
		providerOptions,
		total,
		shown
	}: {
		filters: CatalogFilters;
		providerOptions: ProviderOption[];
		/** models in scope, before the filters */
		total: number;
		/** models after the filters */
		shown: number;
	} = $props();

	const fieldClass =
		'h-8 rounded-lg border border-input bg-background text-sm outline-none transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30';

	// Typing refreshes the list without a navigation per keystroke.
	let pendingQuery: ReturnType<typeof setTimeout> | undefined;
	// the typed text wins over the URL until the next navigation settles it
	let typed = $state<string | undefined>(undefined);
	const draftQuery = $derived(typed ?? filters.q);

	function go(patch: Record<string, string | null>) {
		const current = new URLSearchParams(page.url.search);
		goto(`${page.url.pathname}${searchWith(current, patch)}` as ResolvedPathname, {
			replaceState: true,
			reset: false
		});
	}

	function onQuery(value: string) {
		typed = value;
		clearTimeout(pendingQuery);
		pendingQuery = setTimeout(() => go({ q: value.trim() || null }), 250);
	}
</script>

<div class="flex flex-wrap items-center gap-2">
	<div class="relative w-64">
		<Search
			class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
		/>
		<input
			type="search"
			value={draftQuery}
			oninput={(e) => onQuery(e.currentTarget.value)}
			placeholder="Search models…"
			aria-label="Search models"
			class="{fieldClass} w-full pr-2.5 pl-8 placeholder:text-muted-foreground"
		/>
	</div>

	<div class="relative inline-flex items-center">
		<span
			class="pointer-events-none absolute left-2.5 text-sm text-muted-foreground"
			aria-hidden="true"
		>
			Provider
		</span>
		<select
			value={filters.provider}
			onchange={(e) => go({ provider: e.currentTarget.value })}
			aria-label="Filter by provider"
			class="{fieldClass} appearance-none py-0 pr-7 pl-[4.75rem] font-medium"
		>
			<option value={ANY}>All · {total}</option>
			{#each providerOptions as p (p.value)}
				<option value={p.value}>{p.label} · {p.count}</option>
			{/each}
		</select>
		<ChevronDown
			class="pointer-events-none absolute right-2 size-3.5 text-muted-foreground"
			aria-hidden="true"
		/>
	</div>

	<div class="relative inline-flex items-center">
		<span
			class="pointer-events-none absolute left-2.5 text-sm text-muted-foreground"
			aria-hidden="true"
		>
			Price
		</span>
		<select
			value={filters.band}
			onchange={(e) => go({ band: e.currentTarget.value })}
			aria-label="Filter by price band"
			class="{fieldClass} appearance-none py-0 pr-7 pl-[3.25rem] font-medium"
		>
			<option value={ANY}>Any</option>
			{#each PRICE_BANDS as band (band)}
				<option value={band}>{PRICE_BAND_LABELS[band]}</option>
			{/each}
		</select>
		<ChevronDown
			class="pointer-events-none absolute right-2 size-3.5 text-muted-foreground"
			aria-hidden="true"
		/>
	</div>

	<button
		type="button"
		aria-pressed={filters.used}
		onclick={() => go({ used: filters.used ? null : '1' })}
		class="inline-flex h-8 items-center rounded-lg border px-2.5 text-sm transition-colors {filters.used
			? 'border-foreground/20 bg-foreground/5 text-foreground'
			: 'border-input bg-background text-muted-foreground hover:text-foreground'}"
	>
		Used by us
	</button>

	<span class="ml-auto mono-data text-muted-foreground">{shown} of {total} models</span>
</div>
