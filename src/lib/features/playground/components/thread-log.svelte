<script lang="ts">
	import type { Thread } from '../thread.svelte.ts';
	import Reply from './reply.svelte';
	import StatsLine from './stats-line.svelte';

	let { thread }: { thread: Thread } = $props();
</script>

<ol class="space-y-5" aria-live="polite">
	{#each thread.messages as message (message.id)}
		{#if message.role === 'user'}
			<li
				class="ml-auto max-w-[85%] rounded-2xl bg-muted px-4 py-2.5 text-sm break-words whitespace-pre-wrap"
			>
				{message.content}
			</li>
		{:else}
			<li class="space-y-2">
				{#if message.model}
					<p class="mono-data text-[11px] text-muted-foreground">{message.model}</p>
				{/if}
				{#if message.error}
					<p class="text-sm text-destructive">{message.error}</p>
				{:else if message.content || message.streaming}
					<Reply content={message.content} streaming={message.streaming} />
				{/if}
				{#if message.stopped}
					<p class="mono-data text-[11px] text-muted-foreground">Stopped</p>
				{/if}
				{#if message.stats}
					<StatsLine stats={message.stats} />
				{/if}
			</li>
		{/if}
	{/each}
</ol>
