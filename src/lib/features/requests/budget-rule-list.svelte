<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { aroundSlot, SLOT } from '#lib/i18n.ts';
	import RelativeTime from '#lib/components/data/relative-time.svelte';
	import UsageBar from '#lib/components/data/usage-bar.svelte';
	import { formatUsd } from '#lib/format.ts';
	import { levelName } from '#lib/features/limits/limit-text.ts';
	import type { BudgetRule } from './rules';

	let { rules, showTeams }: { rules: BudgetRule[]; showTeams: boolean } = $props();

	const nameOf = (rule: BudgetRule) => {
		const level = levelName(rule.source.scope, rule.source.name, showTeams);
		return rule.window === 'day'
			? m.requests_budget_daily({ level })
			: m.requests_budget_monthly({ level });
	};
	const [resetsBefore, resetsAfter] = aroundSlot(m.requests_resets({ time: SLOT }));
</script>

<ul class="grid gap-4">
	{#each rules as rule (`${rule.source.scope}-${rule.source.id}-${rule.window}`)}
		<li>
			{#if rule.spentUsd === null}
				<p class="flex flex-wrap justify-between gap-x-4">
					<span class="font-medium">{nameOf(rule)}</span>
					<span class="tabular-nums">{formatUsd(rule.limitUsd)}</span>
				</p>
				<p class="text-xs text-muted-foreground">{m.requests_spend_hidden()}</p>
			{:else}
				<UsageBar label={nameOf(rule)} used={rule.spentUsd} limit={rule.limitUsd} />
			{/if}
			<p
				class="mt-1 flex flex-wrap items-center justify-between gap-x-4 text-xs text-muted-foreground"
			>
				<span>{resetsBefore}<RelativeTime value={rule.resetsAt} />{resetsAfter}</span>
				{#if rule.href}
					<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved on the server -->
					<a
						href={rule.href}
						class="inline-flex min-h-6 items-center text-primary underline-offset-4 hover:underline"
					>
						{m.requests_change_limit()}<span class="sr-only">
							{m.requests_change_limit_of({ name: nameOf(rule) })}
						</span>
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				{/if}
			</p>
		</li>
	{/each}
</ul>
