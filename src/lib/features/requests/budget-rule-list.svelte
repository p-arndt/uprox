<script lang="ts">
	import RelativeTime from '#lib/components/data/relative-time.svelte';
	import UsageBar from '#lib/components/data/usage-bar.svelte';
	import { formatUsd } from '#lib/format.ts';
	import { levelName } from '#lib/features/limits/limit-text.ts';
	import type { BudgetRule } from './rules';

	let { rules, showTeams }: { rules: BudgetRule[]; showTeams: boolean } = $props();

	const nameOf = (rule: BudgetRule) =>
		`${levelName(rule.source.scope, rule.source.name, showTeams)}, ${rule.window === 'day' ? 'daily' : 'monthly'}`;
</script>

<ul class="grid gap-4">
	{#each rules as rule (`${rule.source.scope}-${rule.source.id}-${rule.window}`)}
		<li>
			{#if rule.spentUsd === null}
				<p class="flex flex-wrap justify-between gap-x-4">
					<span class="font-medium">{nameOf(rule)}</span>
					<span class="tabular-nums">{formatUsd(rule.limitUsd)}</span>
				</p>
				<p class="text-xs text-muted-foreground">You can't see what was spent on this level.</p>
			{:else}
				<UsageBar label={nameOf(rule)} used={rule.spentUsd} limit={rule.limitUsd} />
			{/if}
			<p
				class="mt-1 flex flex-wrap items-center justify-between gap-x-4 text-xs text-muted-foreground"
			>
				<span>Resets <RelativeTime value={rule.resetsAt} /></span>
				{#if rule.href}
					<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved on the server -->
					<a
						href={rule.href}
						class="inline-flex min-h-6 items-center text-primary underline-offset-4 hover:underline"
					>
						Change limit<span class="sr-only"> of {nameOf(rule)}</span>
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				{/if}
			</p>
		</li>
	{/each}
</ul>
