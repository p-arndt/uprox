<script lang="ts">
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import { page } from '$app/state';
	import Section from '#lib/components/layout/section.svelte';
	import type { BudgetStatus } from '#lib/features/budget/budget.ts';
	import RequestList from '#lib/features/requests/request-list.svelte';
	import type { RequestEntry } from '#lib/features/requests/types.ts';
	import UsagePanel from '#lib/features/projects/usage-panel.svelte';
	import type { Streamed, UsageAnalysis } from '#lib/features/usage/types.ts';

	let {
		tokenId,
		overview
	}: {
		tokenId: string;
		overview: {
			usage: {
				analysis: UsageAnalysis;
				budgets: Promise<Streamed<BudgetStatus[]>>;
				budgetThreshold: number;
			} | null;
			requests: RequestEntry[] | null;
		};
	} = $props();
</script>

{#if overview.usage}
	<UsagePanel usage={overview.usage} basePath={resolve('/app/tokens/[id]', { id: tokenId })} />
{/if}
{#if overview.requests}
	<Section title={m.tokens_latest_requests()}>
		{#snippet action()}
			{#if overview.requests?.length}
				<a
					href="{resolve('/app/requests')}?token={tokenId}"
					class="font-medium text-primary underline-offset-4 hover:underline"
				>
					{m.tokens_all_requests()}
				</a>
			{/if}
		{/snippet}
		{#if overview.requests.length}
			<RequestList rows={overview.requests} showProjects={page.data.showProjects} hideToken />
		{:else}
			<p class="text-muted-foreground">
				{m.tokens_no_requests()}
			</p>
		{/if}
	</Section>
{/if}
