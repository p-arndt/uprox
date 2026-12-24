<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import StatusMark from '$lib/components/data/status-mark.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import type { Streamed } from '$lib/features/usage/types';
	import type { AttentionRow } from './attention';

	let { result }: { result: Streamed<AttentionRow[]> } = $props();

	const VISIBLE = 5;
	let all = $state(false);
	const rows = $derived(all ? result.value : result.value.slice(0, VISIBLE));
	const hidden = $derived(result.value.length - rows.length);
</script>

{#if result.failed}
	<div role="alert" class="flex flex-wrap items-center gap-x-4 gap-y-2">
		<p>Could not load what needs attention.</p>
		<Button variant="outline" size="sm" class="border-edge" onclick={() => invalidateAll()}>
			Try again
		</Button>
	</div>
{:else if rows.length}
	<section aria-labelledby="needs-attention">
		<h2 id="needs-attention" class="mb-1 text-base font-semibold">Needs attention</h2>
		<ul class="border-b">
			{#each rows as row (row.key)}
				<li class="flex items-baseline justify-between gap-x-6 border-t py-2.5 max-sm:flex-col">
					<span class="max-w-[80ch] min-w-0 break-words">
						<StatusMark status={row.tone} label={row.text} />
					</span>
					<!-- eslint-disable svelte/no-navigation-without-resolve -- built from fixed routes -->
					<a
						href={row.link.href}
						class="inline-flex min-h-6 shrink-0 items-center font-medium text-primary underline-offset-4 hover:underline max-sm:pl-[1.125rem] pointer-coarse:min-h-11"
					>
						{row.link.label}
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				</li>
			{/each}
		</ul>
		{#if hidden > 0}
			<Button variant="ghost" size="sm" class="mt-2 -ml-3" onclick={() => (all = true)}>
				{hidden} more
			</Button>
		{/if}
	</section>
{/if}
