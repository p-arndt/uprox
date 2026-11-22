<script lang="ts">
	import type { Insight, InsightKind } from '#lib/features/overview/types.ts';
	import TileHead from './tile-head.svelte';
	import Layers from '@lucide/svelte/icons/layers';
	import Target from '@lucide/svelte/icons/target';
	import Zap from '@lucide/svelte/icons/zap';
	import TrendingUp from '@lucide/svelte/icons/trending-up';
	import Sparkles from '@lucide/svelte/icons/sparkles';

	let { insights, class: className = '' }: { insights: Insight[]; class?: string } = $props();

	const ICONS: Record<InsightKind, typeof Layers> = {
		'cache-savings': Layers,
		'top-spender': Target,
		'model-cost-ratio': Zap,
		'spend-change': TrendingUp
	};

	function escapeRegExp(s: string): string {
		return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	}

	/** Splits the sentence so the highlighted substrings can be rendered in bold. */
	function segments(text: string, highlights: string[]): { text: string; emphasized: boolean }[] {
		const terms = highlights.filter((h) => h.length > 0).sort((a, b) => b.length - a.length);
		if (terms.length === 0) return [{ text, emphasized: false }];
		const pattern = new RegExp(`(${terms.map(escapeRegExp).join('|')})`);
		return text
			.split(pattern)
			.filter((part) => part.length > 0)
			.map((part) => ({ text: part, emphasized: terms.includes(part) }));
	}
</script>

<article class="flex h-full min-w-0 flex-col gap-4 tile p-5 {className}">
	<TileHead title="Insights" icon={Sparkles} />

	{#if insights.length === 0}
		<p class="text-sm text-muted-foreground">
			Nothing notable yet. Insights appear as traffic builds up.
		</p>
	{:else}
		<ul class="flex flex-col gap-4">
			{#each insights as insight, i (i)}
				{@const Icon = ICONS[insight.kind]}
				<li class="flex items-start gap-3">
					<span
						class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand-ink"
					>
						<Icon class="size-4" />
					</span>
					<p class="pt-1 text-sm leading-relaxed text-muted-foreground">
						{#each segments(insight.text, insight.highlights) as part, j (j)}{#if part.emphasized}<span
									class="font-semibold text-foreground">{part.text}</span
								>{:else}{part.text}{/if}{/each}
					</p>
				</li>
			{/each}
		</ul>
	{/if}

	<p class="mt-auto text-xs text-muted-foreground">
		Computed from request metadata. No prompt content is read.
	</p>
</article>
