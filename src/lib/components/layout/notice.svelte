<script lang="ts">
	import type { Snippet } from 'svelte';
	import StatusMark from '$lib/components/data/status-mark.svelte';

	let {
		tone = 'info',
		title,
		action,
		children
	}: {
		/** attention: will become a problem. alarm: is one now. */
		tone?: 'info' | 'attention' | 'alarm';
		title: string;
		action?: Snippet;
		/** what it means and what to do */
		children?: Snippet;
	} = $props();

	const TONES = {
		info: { wash: 'bg-muted', status: 'off' },
		attention: { wash: 'bg-attention-wash', status: 'attention' },
		alarm: { wash: 'bg-alarm-wash', status: 'alarm' }
	} as const;
</script>

<div
	role={tone === 'alarm' ? 'alert' : 'status'}
	class="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 rounded-lg px-4 py-3 {TONES[
		tone
	].wash}"
>
	<div class="min-w-0 flex-1 basis-56">
		<p class="font-semibold"><StatusMark status={TONES[tone].status} label={title} /></p>
		{#if children}<div class="mt-0.5 max-w-[72ch] pl-[1.125rem]">{@render children()}</div>{/if}
	</div>
	{#if action}<div class="flex shrink-0 items-center gap-2">{@render action()}</div>{/if}
</div>
