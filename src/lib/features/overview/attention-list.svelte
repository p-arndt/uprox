<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { refreshAll } from '$app/navigation';
	import StatusMark from '#lib/components/data/status-mark.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { Streamed } from '#lib/features/usage/types.ts';
	import type { AttentionRow } from './attention';

	let { result }: { result: Streamed<AttentionRow[]> } = $props();

	const VISIBLE = 5;
	let all = $state(false);
	const rows = $derived(all ? result.value : result.value.slice(0, VISIBLE));
	const hidden = $derived(result.value.length - rows.length);
</script>

{#if result.failed}
	<div role="alert" class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
		<p>{m.overview_attention_failed()}</p>
		<Button variant="outline" size="sm" class="border-edge" onclick={() => refreshAll()}>
			{m.requests_try_again()}
		</Button>
	</div>
{:else if rows.length}
	<section
		aria-label={m.overview_attention_label()}
		class="mt-4 rounded-xl px-3.5 {rows.some((row) => row.tone === 'alarm')
			? 'bg-alarm-wash'
			: 'bg-attention-wash'}"
	>
		<ul class="divide-y divide-foreground/10">
			{#each rows as row (row.key)}
				<li class="flex items-baseline justify-between gap-x-6 py-2.5 max-sm:flex-col">
					<span class="max-w-[80ch] min-w-0 break-words">
						<StatusMark status={row.tone} label={row.text} />
					</span>
					<!-- eslint-disable svelte/no-navigation-without-resolve -- built from fixed routes -->
					<a
						href={row.link.href}
						class="inline-flex min-h-6 shrink-0 items-center font-medium text-primary underline-offset-4 hover:underline max-sm:pl-5 pointer-coarse:min-h-11"
					>
						{row.link.label}
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				</li>
			{/each}
		</ul>
		{#if hidden > 0}
			<Button variant="ghost" size="sm" class="mb-1.5 -ml-2" onclick={() => (all = true)}>
				{m.overview_more({ count: hidden })}
			</Button>
		{/if}
	</section>
{/if}
