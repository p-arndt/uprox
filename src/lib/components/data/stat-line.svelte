<script lang="ts" module>
	export interface Stat {
		label: string;
		/** already formatted, see #lib/format */
		value: string;
		/** context for the figure, e.g. "of $2,000.00" */
		note?: string;
		/** percent against the previous period; null when there is none */
		change?: number | null;
		/** whether a rise is bad (cost, errors) or just a fact */
		changeTone?: 'cost' | 'neutral';
	}
</script>

<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import Delta from './delta.svelte';

	// The first figure is the one the page is about and is set larger. The rest are
	// supporting facts on the same baseline.
	let { stats, loading = false }: { stats: Stat[]; loading?: boolean } = $props();
</script>

<dl class="flex flex-wrap items-end gap-x-10 gap-y-5" aria-busy={loading}>
	{#each stats as stat, i (stat.label)}
		<div class="flex min-w-24 flex-col {i === 0 ? 'max-sm:basis-full sm:pr-4' : ''}">
			<dt class="text-muted-foreground">{stat.label}</dt>
			<dd
				class="tabular-nums {i === 0
					? 'text-3xl font-semibold tracking-tight'
					: 'text-xl font-medium tracking-tight'}"
			>
				{#if loading}
					<span
						class="inline-block h-[0.7em] w-24 animate-pulse rounded-sm bg-border"
						aria-hidden="true"
					></span>
					<span class="sr-only">{m.components_loading()}</span>
				{:else}
					{stat.value}
				{/if}
			</dd>
			<dd class="flex min-h-4 gap-x-2 text-xs text-muted-foreground">
				{#if !loading}
					{stat.note}
					{#if stat.change !== undefined}
						<Delta value={stat.change} tone={stat.changeTone} />
					{/if}
				{/if}
			</dd>
		</div>
	{/each}
</dl>
