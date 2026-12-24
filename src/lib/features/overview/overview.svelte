<script lang="ts">
	import { resolve } from '$app/paths';
	import SkeletonLines from '$lib/components/data/skeleton-lines.svelte';
	import PageHeader from '$lib/components/layout/page-header.svelte';
	import PageShell from '$lib/components/layout/page-shell.svelte';
	import Section from '$lib/components/layout/section.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import RequestList from '$lib/features/requests/request-list.svelte';
	import AttentionList from './attention-list.svelte';
	import MonthSummary from './month-summary.svelte';
	import type { loadOverview } from './overview.server';
	import Panel from './panel.svelte';
	import TopTable from './top-table.svelte';

	let {
		overview,
		showProjects,
		mayCreateToken
	}: {
		overview: Awaited<ReturnType<typeof loadOverview>>;
		showProjects: boolean;
		mayCreateToken: boolean;
	} = $props();

	const byProject = $derived(overview.second === 'project');
	const modelHref = (row: { key: string }) =>
		`${resolve('/app/models')}?model=${encodeURIComponent(row.key)}`;
	const otherHref = (row: { key: string }) =>
		byProject
			? resolve('/app/projects/[id]', { id: row.key })
			: resolve('/app/tokens/[id]', { id: row.key });
</script>

<PageShell>
	<PageHeader title="Overview" description="This month (UTC)">
		{#snippet action()}
			{#if mayCreateToken}<Button href="{resolve('/app/tokens')}?new=1">New token</Button>{/if}
		{/snippet}
	</PageHeader>

	<AttentionList result={overview.attention} />

	<Panel name="this month's figures" source={overview.month}>
		{#snippet loading()}<div class="min-h-72"><SkeletonLines lines={3} /></div>{/snippet}
		{#snippet children(figures)}{#if figures}<MonthSummary {figures} />{/if}{/snippet}
	</Panel>

	<!-- On a narrow page the latest requests matter more than the rankings. -->
	<div class="grid gap-x-12 gap-y-10 max-lg:order-last lg:grid-cols-2">
		<Section title="Top models">
			<Panel name="the top models" source={overview.models}>
				{#snippet loading()}
					<TopTable caption="Top models" label="Model" rows={[]} href={modelHref} loading />
				{/snippet}
				{#snippet children(rows)}
					<TopTable caption="Top models" label="Model" {rows} href={modelHref} mono />
				{/snippet}
			</Panel>
		</Section>
		<Section title={byProject ? 'Top projects' : 'Top tokens'}>
			<Panel name={byProject ? 'the top projects' : 'the top tokens'} source={overview.others}>
				{#snippet loading()}
					<TopTable
						caption="Loading"
						label={byProject ? 'Project' : 'Token'}
						rows={[]}
						href={otherHref}
						loading
					/>
				{/snippet}
				{#snippet children(rows)}
					<TopTable
						caption={byProject ? 'Top projects' : 'Top tokens'}
						label={byProject ? 'Project' : 'Token'}
						{rows}
						href={otherHref}
					/>
				{/snippet}
			</Panel>
		</Section>
	</div>

	<Section title="Latest requests">
		{#snippet action()}
			<a
				href={resolve('/app/requests')}
				class="inline-flex min-h-6 items-center font-medium text-primary underline-offset-4 hover:underline"
				>All requests</a
			>
		{/snippet}
		<Panel name="the latest requests" source={overview.latest}>
			{#snippet loading()}<div class="min-h-72"><SkeletonLines lines={5} /></div>{/snippet}
			{#snippet children(rows)}
				{#if rows.length}
					<RequestList {rows} {showProjects} compact />
				{:else}
					<p class="text-muted-foreground">
						No requests yet. They appear here once an app sends one.
					</p>
				{/if}
			{/snippet}
		</Panel>
	</Section>
</PageShell>
