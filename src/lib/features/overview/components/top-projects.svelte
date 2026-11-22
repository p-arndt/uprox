<script lang="ts">
	import type { ProjectShare } from '#lib/features/overview/types.ts';
	import { formatPct, formatUsd } from '#lib/format.ts';
	import TileHead from './tile-head.svelte';

	let { projects, class: className = '' }: { projects: ProjectShare[]; class?: string } = $props();
</script>

<article class="flex h-full min-w-0 flex-col gap-4 tile p-5 {className}">
	<TileHead title="Top projects" meta="share of spend" />

	{#if projects.length === 0}
		<p class="text-sm text-muted-foreground">No spend this month yet.</p>
	{:else}
		<ul class="flex flex-col gap-4">
			{#each projects as project (project.id)}
				<li class="flex flex-col gap-2">
					<div class="flex items-baseline justify-between gap-3 text-sm">
						<span class="min-w-0 truncate font-medium">{project.name}</span>
						<span class="shrink-0 tabular-nums">
							{formatUsd(project.spendUsd)}
							<span class="ml-1 text-xs text-muted-foreground">{formatPct(project.share, 0)}</span>
						</span>
					</div>
					<div class="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
						<div
							class="h-full rounded-full bg-brand-strong"
							style="width: {project.share * 100}%"
						></div>
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</article>
