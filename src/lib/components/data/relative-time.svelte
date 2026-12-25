<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { onMount } from 'svelte';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { relativeLabel } from './relative-time';

	let {
		value,
		empty = m.relative_time_never()
	}: {
		value: Date | string | null | undefined;
		/** shown for null, e.g. "Never" or "No expiry" */
		empty?: string;
	} = $props();

	const date = $derived(value ? new Date(value) : null);
	let now = $state(Date.now());
	// The server does not know the viewer's time zone, so the exact time is set in the browser.
	let mounted = $state(false);

	onMount(() => {
		mounted = true;
		const timer = setInterval(() => (now = Date.now()), 30_000);
		return () => clearInterval(timer);
	});
</script>

{#if date}
	<time
		datetime={date.toISOString()}
		class="whitespace-nowrap tabular-nums"
		title={mounted
			? date.toLocaleString(getLocale(), { dateStyle: 'medium', timeStyle: 'medium' })
			: undefined}
	>
		{relativeLabel(date.getTime(), now)}
	</time>
{:else}
	<span class="text-muted-foreground">{empty}</span>
{/if}
