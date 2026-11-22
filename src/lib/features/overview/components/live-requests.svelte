<script lang="ts">
	import type { RecentRequest } from '#lib/features/overview/types.ts';
	import { formatDuration, formatUsd } from '#lib/format.ts';
	import { resolve } from '$app/paths';
	import TileHead from './tile-head.svelte';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';

	let { recent, class: className = '' }: { recent: RecentRequest[]; class?: string } = $props();

	const tokenFormat = new Intl.NumberFormat('en-US', {
		notation: 'compact',
		maximumFractionDigits: 1
	});

	const STATUS = {
		ok: { dot: 'bg-success', label: 'OK' },
		error: { dot: 'bg-[var(--danger)]', label: 'Error' },
		denied: { dot: 'bg-[var(--warning)]', label: 'Denied' }
	} as const;

	function timeOf(at: string): string {
		return new Date(at).toLocaleTimeString('en-GB', {
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit',
			hour12: false
		});
	}
</script>

<article class="flex h-full min-w-0 flex-col gap-3 tile p-5 {className}">
	<TileHead title="Recent requests">
		{#snippet actions()}
			<div class="flex items-center gap-3">
				<span
					class="inline-flex items-center gap-1.5 rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand-ink"
				>
					<span class="dot-pulse relative size-1.5 rounded-full bg-brand-strong"></span>
					Live
				</span>
				<a
					href={resolve('app/audit')}
					class="inline-flex items-center gap-1 text-xs font-medium text-brand-ink hover:underline"
				>
					Open requests
					<ArrowRight class="size-3" />
				</a>
			</div>
		{/snippet}
	</TileHead>

	{#if recent.length === 0}
		<p class="text-sm text-muted-foreground">No requests yet.</p>
	{:else}
		<ul class="divide-y">
			{#each recent as r (r.id)}
				{@const status = STATUS[r.status]}
				<li
					class="grid grid-cols-[10px_minmax(0,1fr)_auto] items-center gap-x-3 py-2.5 text-sm md:grid-cols-[10px_4.75rem_minmax(0,1fr)_6.5rem_4.5rem_4rem]"
				>
					<span
						class="size-2 rounded-full {status.dot}"
						title={r.statusCode ? `${r.statusCode} ${status.label}` : status.label}
					>
						<span class="sr-only">{status.label}</span>
					</span>
					<span class="hidden font-mono text-xs text-muted-foreground tabular-nums md:block"
						>{timeOf(r.at)}</span
					>
					<div class="flex min-w-0 flex-col gap-0.5">
						<span class="truncate">{r.project ?? '—'}</span>
						<code class="truncate font-mono text-xs text-muted-foreground">{r.model ?? '—'}</code>
					</div>
					<span
						class="hidden text-right font-mono text-xs text-muted-foreground tabular-nums md:block"
						>{tokenFormat.format(r.inputTokens)} → {tokenFormat.format(r.outputTokens)}</span
					>
					<span class="text-right tabular-nums">{formatUsd(r.costUsd)}</span>
					<span class="hidden text-right text-muted-foreground tabular-nums md:block"
						>{formatDuration(r.latencyMs)}</span
					>
				</li>
			{/each}
		</ul>
	{/if}
</article>
