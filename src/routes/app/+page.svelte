<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.js';
	import { isOrgAdmin } from '#lib/permissions.ts';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import Plus from '@lucide/svelte/icons/plus';
	import type { OverviewData } from '#lib/features/overview/types.ts';
	import SetupChecklist from '#lib/features/overview/components/setup-checklist.svelte';
	import SpendHero from '#lib/features/overview/components/spend-hero.svelte';
	import Health from '#lib/features/overview/components/health.svelte';
	import Insights from '#lib/features/overview/components/insights.svelte';
	import Attention from '#lib/features/overview/components/attention.svelte';
	import TopProjects from '#lib/features/overview/components/top-projects.svelte';
	import ModelMix from '#lib/features/overview/components/model-mix.svelte';
	import LiveRequests from '#lib/features/overview/components/live-requests.svelte';

	let {
		data
	}: {
		data: {
			user: { name: string };
			overview: OverviewData;
			stats: { projects: number; providers: number; activeTokens: number; requests: number };
			hasSandbox: boolean;
			setupRequested: boolean;
			sandboxDays?: number;
			actor: { role: string };
		};
	} = $props();

	// The server cannot know the viewer's clock or timezone, so it renders a neutral
	// greeting and the time-of-day wording is decided after mount.
	let greeting = $state('Hello');
	onMount(() => {
		const hour = new Date().getHours();
		if (hour < 5) greeting = 'Good night';
		else if (hour < 12) greeting = 'Good morning';
		else if (hour < 18) greeting = 'Good afternoon';
		else greeting = 'Good evening';
	});

	const firstName = $derived(data.user.name.trim().split(/\s+/)[0] ?? '');
	const title = $derived(firstName ? `${greeting}, ${firstName}` : greeting);
</script>

<PageShell width="wide">
	<PageHeader {title} description="Here's your gateway this month">
		{#snippet action()}
			<Button href={resolve('app/tokens')}><Plus class="size-4" /> New token</Button>
		{/snippet}
	</PageHeader>

	{#if data.setupRequested || !data.overview.hasTraffic}
		<SetupChecklist
			stats={data.stats}
			admin={isOrgAdmin(data.actor.role)}
			sandboxDays={data.sandboxDays}
			hasSandbox={data.hasSandbox}
		/>
	{/if}

	{#if data.overview.hasTraffic}
		{@const overview = data.overview}
		<section class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4" aria-label="Overview">
			<SpendHero spend={overview.spend} class="md:col-span-2 xl:col-span-2 xl:row-span-2" />
			<Health health={overview.health} />
			<Insights insights={overview.insights} class="xl:row-span-2" />
			<Attention items={overview.attention} class="md:col-span-2 xl:col-span-1" />
			<TopProjects projects={overview.topProjects} />
			<ModelMix models={overview.modelMix} />
			<LiveRequests recent={overview.recent} class="md:col-span-2 xl:col-span-2" />
		</section>
	{/if}
</PageShell>
