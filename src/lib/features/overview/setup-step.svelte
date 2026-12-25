<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import type { Snippet } from 'svelte';
	import Check from '@lucide/svelte/icons/check';

	let {
		number,
		title,
		state,
		result,
		children
	}: {
		number: number;
		title: string;
		state: 'done' | 'current' | 'later';
		/** what a finished step brought */
		result?: string;
		/** only the current step is open */
		children: Snippet;
	} = $props();
</script>

<li
	aria-current={state === 'current' ? 'step' : undefined}
	class="grid grid-cols-[1.75rem_minmax(0,1fr)] border-t py-4 last:border-b"
>
	<span
		class="leading-6 font-medium tabular-nums {state === 'current'
			? 'text-primary'
			: 'text-muted-foreground'}"
	>
		{#if state === 'done'}
			<Check class="mt-1 size-4 text-foreground" aria-hidden="true" />
			<span class="sr-only">{m.overview_step_done()}</span>
		{:else}
			{number}
		{/if}
	</span>
	<div class="min-w-0">
		<div class="flex flex-wrap items-baseline justify-between gap-x-6">
			<h2
				class="text-base {state === 'current'
					? 'font-semibold'
					: state === 'later'
						? 'font-medium text-muted-foreground'
						: 'font-medium'}"
			>
				{title}
			</h2>
			{#if state === 'done' && result}
				<p class="min-w-0 break-words text-muted-foreground">{result}</p>
			{/if}
		</div>
		{#if state === 'current'}<div class="mt-1 pb-3">{@render children()}</div>{/if}
	</div>
</li>
