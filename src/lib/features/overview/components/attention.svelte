<script lang="ts">
	import type { AttentionItem } from '#lib/features/overview/types.ts';
	import type { ResolvedPathname } from '$app/types';
	import TileHead from './tile-head.svelte';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Check from '@lucide/svelte/icons/check';

	let { items, class: className = '' }: { items: AttentionItem[]; class?: string } = $props();

	// Targets come from the server as app paths; the type is asserted, not resolved.
	const link = (href: string) => href as ResolvedPathname;
</script>

<article class="flex h-full min-w-0 flex-col gap-4 tile p-5 {className}">
	<TileHead title="Needs attention">
		{#snippet actions()}
			{#if items.length > 0}
				<span class="rounded-full bg-muted px-2 text-xs font-medium tabular-nums"
					>{items.length}</span
				>
			{/if}
		{/snippet}
	</TileHead>

	{#if items.length === 0}
		<p class="flex items-center gap-2 text-sm text-muted-foreground">
			<Check class="size-4 text-success" />
			All clear. Nothing needs your attention.
		</p>
	{:else}
		<ul class="flex flex-col gap-4">
			{#each items as item, i (i)}
				<li class="flex items-start gap-3">
					<span
						class="mt-1.5 size-2 shrink-0 rounded-full {item.level === 'danger'
							? 'bg-[var(--danger)]'
							: 'bg-[var(--warning)]'}"
						aria-hidden="true"
					></span>
					<div class="min-w-0">
						<p class="text-sm leading-snug">{item.text}</p>
						<a
							href={link(item.href)}
							class="mt-1 inline-flex items-center gap-1 text-xs font-medium text-brand-ink hover:underline"
						>
							{item.action}
							<ArrowRight class="size-3" />
						</a>
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</article>
