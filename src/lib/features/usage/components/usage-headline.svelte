<script lang="ts">
	import { headlineFigures } from '$lib/features/usage/headline';
	import type { UsageTotals } from '$lib/features/usage/types';
	import UsageChange from './usage-change.svelte';

	let {
		totals,
		prevTotals,
		comparison,
		comparedWith
	}: {
		totals: UsageTotals;
		/** previous window; null while it streams in or when it failed */
		prevTotals: UsageTotals | null;
		comparison: 'pending' | 'ready' | 'failed';
		/** the previous window's exact dates */
		comparedWith: string;
	} = $props();

	const figures = $derived(headlineFigures(totals, prevTotals));
</script>

<div class="@container/figures">
	<dl
		class="grid grid-cols-2 gap-x-5 gap-y-6 @[34rem]/figures:grid-cols-3 @[66rem]/figures:grid-cols-[1.3fr_repeat(5,1fr)] @[66rem]/figures:gap-x-0"
	>
		{#each figures as figure, i (figure.label)}
			<div
				class="flex min-w-0 flex-col justify-end {i === 0
					? 'max-[34rem]:col-span-2'
					: '@[66rem]/figures:border-l @[66rem]/figures:pl-5'}"
			>
				<dt class="text-muted-foreground">{figure.label}</dt>
				<dd class="tracking-tight {i === 0 ? 'text-3xl font-semibold' : 'text-xl font-medium'}">
					{figure.value}
				</dd>
				<!-- Two lines high in every column, so the figures share one baseline. -->
				<dd class="min-h-8 text-xs text-muted-foreground" title="Compared with {comparedWith}">
					{#if comparison === 'failed'}
						No comparison
					{:else if figure.change === undefined}
						<span
							class="inline-block h-2 w-14 animate-pulse rounded-sm bg-border"
							aria-hidden="true"
						></span>
					{:else}
						<UsageChange change={figure.change} />
					{/if}
					{#if figure.note}<span class="block">{figure.note}</span>{/if}
				</dd>
			</div>
		{/each}
	</dl>
	<p class="mt-3 text-xs text-muted-foreground">Changes are against {comparedWith}.</p>
</div>
