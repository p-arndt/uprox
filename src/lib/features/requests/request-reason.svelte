<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import SkeletonLines from '#lib/components/data/skeleton-lines.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import LimitsInEffect from '#lib/features/limits/limits-in-effect.svelte';
	import { can } from '#lib/permissions.ts';
	import { endpointLabel } from '#lib/scopes.ts';
	import BudgetRuleList from './budget-rule-list.svelte';
	import ConnectionTest from './connection-test.svelte';
	import { explain } from './outcome';
	import { blockedUntil, type RequestRules } from './rules';
	import type { RequestEntry } from './types';

	// Why a request was refused or failed. The level is never read out of the text: the rules
	// that apply now stand below it.
	let {
		entry,
		rules,
		onretry
	}: {
		entry: RequestEntry;
		/** undefined while they load */
		rules: { value: RequestRules | null; failed: boolean } | undefined;
		onretry: () => void;
	} = $props();

	const why = $derived(explain(entry));
	const mayConnect = $derived(can(page.data.bindings ?? [], 'connections.write'));
	const showTeams = $derived(page.data.showTeams !== false);
	const scope = $derived({
		type: 'project',
		projectId: entry.projectId,
		teamId: entry.teamId
	} as const);

	const current = $derived(rules?.value ?? null);
	const until = $derived(
		current?.kind === 'budget' && current.result.status === 'ok'
			? blockedUntil(current.result.data, new Date(entry.createdAt))
			: null
	);
	const time = $derived(
		new Date(entry.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
	);
	const utc = (date: Date) =>
		`${new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(date)}, 00:00 UTC`;
</script>

{#snippet retry()}
	<Button variant="outline" size="sm" class="mt-3 border-edge" onclick={onretry}>Try again</Button>
{/snippet}

{#if why}
	<section aria-labelledby="request-reason" class="grid gap-3">
		<div>
			<h3 id="request-reason" class="font-semibold">{why.title}</h3>
			<p class="mt-1 break-words whitespace-pre-wrap">
				{entry.detail || 'No reason was recorded.'}
			</p>
		</div>
		{#if why.hint}<p class="text-muted-foreground">{why.hint}</p>{/if}
		{#if until}
			<p class="text-muted-foreground">Raise the limit or wait until {utc(until)}.</p>
		{/if}

		{#if why.offer === 'models'}
			<div class="flex flex-wrap gap-2">
				<Button href={resolve('/app/models')} variant="outline" size="sm" class="border-edge">
					Models
				</Button>
				{#if mayConnect}
					<Button
						href={resolve('/app/connections')}
						variant="outline"
						size="sm"
						class="border-edge"
					>
						Connections
					</Button>
				{/if}
			</div>
		{:else if why.offer === 'test' && mayConnect && entry.connectionId && entry.connectionLabel}
			{#key entry.id}
				<ConnectionTest connectionId={entry.connectionId} label={entry.connectionLabel} />
			{/key}
		{/if}

		{#if why.rules}
			<div class="mt-2 grid gap-3">
				<div>
					<h4 class="font-medium">Rules that apply now</h4>
					<p class="text-xs text-muted-foreground">
						Rules as they are now. They may have changed since {time}.
					</p>
				</div>
				{#if !rules}
					<SkeletonLines lines={4} />
				{:else if rules.failed || !current}
					<div role="status">
						<p>Could not load the current rules.</p>
						{@render retry()}
					</div>
				{:else if current.result.status === 'unavailable'}
					<div role="status">
						<p>The gateway is not answering, so the current rules can't be shown.</p>
						{#if mayConnect}<p class="mt-1 text-muted-foreground">{current.result.reason}.</p>{/if}
						{@render retry()}
					</div>
				{:else if current.result.status === 'not_found'}
					<p>This token is no longer active, so it has no current rules.</p>
				{:else if current.kind === 'budget'}
					{#if current.result.data.length}
						<BudgetRuleList rules={current.result.data} {showTeams} />
					{:else}
						<p>No budget applies to this token any more.</p>
					{/if}
				{:else}
					<LimitsInEffect
						result={current.result}
						connections={current.connections}
						only={current.kind}
						{scope}
					/>
					{#if current.kind === 'access' && current.endpoints}
						<p>
							<span class="text-muted-foreground">Endpoints of this token:</span>
							{current.endpoints.length
								? current.endpoints.map(endpointLabel).join(', ')
								: 'All endpoints'}
						</p>
					{/if}
				{/if}
			</div>
		{/if}
	</section>
{/if}
