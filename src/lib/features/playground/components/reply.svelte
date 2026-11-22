<script lang="ts">
	import { inlineRuns, replyBlocks } from '../markdown.ts';

	let { content, streaming = false }: { content: string; streaming?: boolean } = $props();

	const blocks = $derived(replyBlocks(content));
</script>

<div class="space-y-3 text-sm leading-relaxed break-words">
	{#each blocks as block, i (i)}
		{#if block.kind === 'code'}
			<pre
				class="overflow-x-auto rounded-lg bg-muted p-3 mono-data text-[12px] leading-relaxed"><code
					data-lang={block.lang || undefined}>{block.text}</code
				></pre>
		{:else}
			<p class="whitespace-pre-wrap">
				{#each inlineRuns(block.text) as run, j (j)}{#if run.code}<code
							class="rounded bg-muted px-1 py-0.5 mono-data text-[12px]">{run.text}</code
						>{:else}{run.text}{/if}{/each}
			</p>
		{/if}
	{/each}
	{#if streaming}
		<span class="inline-block size-1.5 animate-pulse rounded-full bg-brand-strong" role="status"
			><span class="sr-only">Streaming</span></span
		>
	{/if}
</div>
