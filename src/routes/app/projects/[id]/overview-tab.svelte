<script lang="ts">
	import { resolve } from '$app/paths';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import SpendHero from '#lib/features/overview/components/spend-hero.svelte';
	import { EXPIRY_WINDOW_DAYS } from '#lib/features/overview/attention.ts';
	import type { OverviewData } from '#lib/features/overview/types.ts';
	import { tokenStatus, type Token } from '#lib/features/tokens/tokens.ts';
	import { formatCount, formatDateTime, formatUsd, relativeTime } from '#lib/format.ts';
	import Activity from '@lucide/svelte/icons/activity';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import BudgetMeter from './budget-meter.svelte';
	import { hubHref } from './hub.ts';

	let {
		overview,
		base,
		projectId,
		envName,
		envSlug,
		envBudgetUsd,
		projectBudgetUsd,
		envSpendUsd,
		projectSpendUsd,
		tokens,
		threshold
	}: {
		overview: OverviewData;
		base: string;
		projectId: string;
		envName: string;
		envSlug: string;
		/** monthly ceilings from the limits chain; 0 = none */
		envBudgetUsd: number;
		projectBudgetUsd: number;
		envSpendUsd: number;
		projectSpendUsd: number;
		/** the environment's tokens, revoked ones included */
		tokens: Token[];
		threshold: number;
	} = $props();

	const spend = $derived({
		...overview.spend,
		budgetUsd: envBudgetUsd > 0 ? envBudgetUsd : null
	});
	const hasBudget = $derived(envBudgetUsd > 0 || projectBudgetUsd > 0);

	const now = Date.now();
	const expiryCutoff = now + EXPIRY_WINDOW_DAYS * 86_400_000;
	const active = $derived(tokens.filter((t) => tokenStatus(t).label === 'active'));
	const expiring = $derived(
		active.filter((t) => t.expiresAt && new Date(t.expiresAt).getTime() <= expiryCutoff)
	);

	const auditHref = $derived(
		`${resolve('/app/audit')}?project=${encodeURIComponent(projectId)}&env=${encodeURIComponent(envSlug)}`
	);

	const STATUS_LABEL: Record<string, string> = { ok: 'OK', error: 'Error', denied: 'Denied' };
	const STATUS_DOT: Record<string, string> = {
		ok: 'bg-success',
		error: 'bg-destructive',
		denied: 'bg-warning'
	};
</script>

<div class="grid gap-4 lg:grid-cols-3">
	<div class="min-w-0 lg:col-span-2">
		<SpendHero {spend} class="h-full" />
	</div>

	<div class="flex min-w-0 flex-col gap-4">
		<section class="space-y-4 tile p-5">
			<div class="space-y-1">
				<h2 class="text-sm font-medium">Monthly budget</h2>
				<p class="text-xs text-muted-foreground">Spend this month against the ceilings in force.</p>
			</div>
			{#if hasBudget}
				{#if envBudgetUsd > 0}
					<BudgetMeter
						label={`${envName} environment`}
						spentUsd={envSpendUsd}
						budgetUsd={envBudgetUsd}
						{threshold}
					/>
				{/if}
				{#if projectBudgetUsd > 0}
					<BudgetMeter
						label="Whole project"
						spentUsd={projectSpendUsd}
						budgetUsd={projectBudgetUsd}
						{threshold}
					/>
				{/if}
			{:else}
				<p class="text-sm text-muted-foreground">
					No monthly budget on this environment or project.
					<a
						href={hubHref(base, 'limits', envSlug)}
						class="font-medium underline underline-offset-4">Set one under Limits</a
					>.
				</p>
			{/if}
		</section>

		<section class="space-y-3 tile p-5">
			<div class="flex items-start justify-between gap-3">
				<div class="space-y-1">
					<h2 class="text-sm font-medium">Tokens</h2>
					<p class="mono-data text-muted-foreground">
						{active.length} active · {expiring.length} expiring in {EXPIRY_WINDOW_DAYS} days
					</p>
				</div>
				<a
					href={hubHref(base, 'tokens', envSlug)}
					class="inline-flex items-center gap-1 text-sm font-medium underline-offset-4 hover:underline"
				>
					Manage <ArrowRight class="size-3.5" />
				</a>
			</div>
			{#if expiring.length > 0}
				<ul class="space-y-1 text-sm">
					{#each expiring.slice(0, 3) as t (t.id)}
						<li class="flex items-baseline justify-between gap-3">
							<span class="truncate">{t.name}</span>
							<time class="mono-data text-muted-foreground" title={formatDateTime(t.expiresAt)}>
								{relativeTime(t.expiresAt)}
							</time>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	</div>
</div>

<section class="mt-4 space-y-3 tile p-5">
	<div class="flex flex-wrap items-end justify-between gap-3">
		<div class="space-y-1">
			<h2 class="text-sm font-medium">Recent requests</h2>
			<p class="text-sm text-muted-foreground">
				The last {overview.recent.length || 5} requests through {envName}.
			</p>
		</div>
		{#if overview.recent.length > 0}
			<Button href={auditHref} variant="outline" size="sm">View all</Button>
		{/if}
	</div>

	{#if overview.recent.length === 0}
		<EmptyState
			icon={Activity}
			title={`No requests in ${envName} yet`}
			description="Once a client sends traffic with a token from this environment, its requests show up here."
		>
			<Button href={hubHref(base, 'connect', envSlug)} size="sm">Connect a client</Button>
		</EmptyState>
	{:else}
		<div class="data-table">
			<Table.Root>
				<Table.Header>
					<Table.Row>
						<Table.Head>When</Table.Head>
						<Table.Head>Status</Table.Head>
						<Table.Head>Model</Table.Head>
						<Table.Head data-numeric>Tokens in → out</Table.Head>
						<Table.Head data-numeric>Cost</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each overview.recent as r (r.id)}
						<Table.Row>
							<Table.Cell class="text-muted-foreground">
								<time datetime={r.at} title={formatDateTime(r.at)}>{relativeTime(r.at)}</time>
							</Table.Cell>
							<Table.Cell>
								<span class="inline-flex items-center gap-1.5 text-sm">
									<span class="size-1.5 rounded-full {STATUS_DOT[r.status]}"></span>
									{STATUS_LABEL[r.status] ?? r.status}
									{#if r.statusCode}<span class="mono-data text-muted-foreground"
											>{r.statusCode}</span
										>{/if}
								</span>
							</Table.Cell>
							<Table.Cell class="max-w-56 truncate mono-data" title={r.model ?? ''}>
								{r.model ?? '—'}
							</Table.Cell>
							<Table.Cell data-numeric>
								{formatCount(r.inputTokens)} → {formatCount(r.outputTokens)}
							</Table.Cell>
							<Table.Cell data-numeric>{formatUsd(r.costUsd)}</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>
	{/if}
</section>
