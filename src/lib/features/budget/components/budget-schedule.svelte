<script lang="ts">
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import { budgetLevel, type BudgetKind } from '#lib/features/budget/budget.ts';
	import { formatResetsIn, type BudgetScheduleRow } from '#lib/features/budget/schedule.ts';
	import { formatUsd } from '#lib/format.ts';

	// Every spend ceiling in scope, one row per window: where it applies, how much
	// of it is used, when it resets, and where a monthly window is heading. The
	// rows arrive sorted most-used first. Amber marks the alert threshold, red the
	// ceiling itself, the same semantics as the alert banner above.

	let {
		rows,
		threshold
	}: {
		rows: BudgetScheduleRow[];
		/** the org's alert threshold as a fraction (0–1) */
		threshold?: number;
	} = $props();

	const LEVEL: Record<BudgetKind, string> = {
		instance: 'Org',
		team: 'Team',
		project: 'Project',
		environment: 'Environment',
		token: 'Token'
	};

	const FILL: Record<string, string> = {
		ok: 'bg-emerald-500',
		warn: 'bg-amber-500',
		over: 'bg-destructive'
	};

	const TEXT: Record<string, string> = {
		ok: '',
		warn: 'text-amber-600 dark:text-amber-400',
		over: 'text-destructive'
	};

	// The instance ceiling has no page of its own to link to.
	function hrefOf(row: BudgetScheduleRow): ResolvedPathname | null {
		switch (row.kind) {
			case 'project':
			case 'environment':
				return resolve('/app/projects/[id]', { id: row.id });
			case 'team':
				return resolve('/app/teams/[id]', { id: row.id });
			case 'token':
				return resolve('/app/tokens/[id]', { id: row.id });
			case 'instance':
				return null;
		}
	}

	const now = new Date();
</script>

<ul class="divide-y">
	{#each rows as r (r.key)}
		{@const level = budgetLevel(r.fraction, threshold)}
		{@const pct = Math.round(r.fraction * 100)}
		{@const href = hrefOf(r)}
		<li
			class="grid gap-x-6 gap-y-2 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] md:items-center"
		>
			<div class="flex min-w-0 items-center gap-2">
				<span
					class="shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium text-muted-foreground"
				>
					{LEVEL[r.kind]}
				</span>
				{#if href}
					<a {href} class="truncate font-medium hover:underline" title={r.name}>{r.name}</a>
				{:else}
					<span class="truncate font-medium" title={r.name}>{r.name}</span>
				{/if}
			</div>

			<div class="min-w-0">
				<div class="flex items-baseline justify-between gap-3 text-sm tabular-nums">
					<span>
						<span class="font-medium {TEXT[level]}">{formatUsd(r.spentUsd)}</span>
						<span class="text-muted-foreground">of {formatUsd(r.budgetUsd)}</span>
					</span>
					<span class="font-medium {TEXT[level]}">{pct}%</span>
				</div>
				<div
					class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted"
					role="progressbar"
					aria-label="{r.name} {r.cadence} budget used"
					aria-valuemin={0}
					aria-valuemax={100}
					aria-valuenow={Math.min(100, pct)}
				>
					<div
						class="h-full rounded-full {FILL[level]}"
						style="width: {Math.max(2, Math.min(100, pct))}%"
					></div>
				</div>
			</div>

			<div
				class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs text-muted-foreground md:justify-end"
			>
				<span class="capitalize">{r.cadence} · resets {formatResetsIn(r.resetsAt, now)}</span>
				{#if r.forecastUsd !== null}
					<span class={r.forecastUsd >= r.budgetUsd ? 'font-medium text-destructive' : ''}>
						Forecast {formatUsd(r.forecastUsd)} by month end
					</span>
				{/if}
			</div>
		</li>
	{/each}
</ul>
