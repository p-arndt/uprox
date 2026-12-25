<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { resolve } from '$app/paths';
	import SkeletonLines from '#lib/components/data/skeleton-lines.svelte';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import AttentionList from './attention-list.svelte';
	import LatestRequests from './latest-requests.svelte';
	import type { loadOverview } from './overview.server';
	import Panel from './panel.svelte';
	import Traffic from './traffic.svelte';
	import { OVERVIEW_RANGES, type OverviewRange, type Selection } from './usage-cells';

	let {
		overview,
		mayCreateToken
	}: {
		overview: Awaited<ReturnType<typeof loadOverview>>;
		mayCreateToken: boolean;
	} = $props();

	let selection = $state.raw<Selection | null>(null);

	// `overview` keeps the page from turning into the setup while there is no request.
	const rangeHref = (range: OverviewRange) => `${resolve('/app')}?overview=1&range=${range.key}`;
</script>

<div class="mx-auto flex w-full max-w-[100rem] flex-col">
	<PageHeader title={m.nav_overview()}>
		{#snippet action()}
			<nav aria-label={m.overview_range_label()} class="mr-2 flex">
				{#each OVERVIEW_RANGES as range (range.key)}
					<!-- eslint-disable svelte/no-navigation-without-resolve -- rangeHref resolves -->
					<a
						href={rangeHref(range)}
						aria-current={overview.range === range.key ? 'true' : undefined}
						aria-label={range.label()}
						data-sveltekit-reset={false}
						data-sveltekit-replacestate
						class="flex h-8 min-w-10 items-center justify-center rounded-lg px-2 font-medium tabular-nums pointer-coarse:h-11 {overview.range ===
						range.key
							? 'bg-muted text-foreground'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						{range.key}
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				{/each}
			</nav>
			{#if mayCreateToken}<Button href="{resolve('/app/tokens')}?new=1">
					{m.nav_new_token()}
				</Button>{/if}
		{/snippet}
	</PageHeader>

	<AttentionList result={overview.attention} />

	<div class="mt-5">
		<Panel name={m.overview_panel_figures()} source={overview.figures}>
			{#snippet loading()}<div class="min-h-[60rem]"><SkeletonLines lines={5} /></div>{/snippet}
			{#snippet children(figures)}
				{#if figures}<Traffic {figures} second={overview.second} bind:selection />{/if}
			{/snippet}
		</Panel>
	</div>

	<section aria-labelledby="latest-requests" class="mt-11">
		<div class="mb-2 flex items-baseline justify-between gap-4">
			<h2 id="latest-requests" class="text-lg font-semibold tracking-tight">
				{m.overview_latest_title()}
			</h2>
			<a
				href={resolve('/app/requests')}
				class="inline-flex min-h-6 items-center font-medium text-primary underline-offset-4 hover:underline"
			>
				{m.overview_all_requests()}
			</a>
		</div>
		<Panel name={m.overview_panel_latest()} source={overview.latest}>
			{#snippet loading()}<div class="min-h-[28rem]"><SkeletonLines lines={7} /></div>{/snippet}
			{#snippet children(rows)}
				<LatestRequests {rows} second={overview.second} {selection} />
			{/snippet}
		</Panel>
	</section>
</div>
