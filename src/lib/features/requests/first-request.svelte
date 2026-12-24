<script lang="ts">
	import { resolve } from '$app/paths';
	import StatusMark from '$lib/components/data/status-mark.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { formatDuration } from '$lib/format';
	import { fetchRequestPage } from './fetch-page';
	import { formatCost } from './money';
	import { costKind, explain, statusMark } from './outcome';
	import { startPolling } from './poller';
	import type { RequestEntry } from './types';

	// Waits for the first request a client sends with a token that was just issued.
	let {
		tokenId,
		onrequest
	}: {
		tokenId: string;
		/** called for every new request that is seen, also a refused one */
		onrequest?: (entry: RequestEntry) => void;
	} = $props();

	const INTERVAL_MS = 2_000;
	const GIVE_UP_MS = 10 * 60_000;

	let entry = $state.raw<RequestEntry | null>(null);
	let stopped = $state(false);
	let round = $state(0);

	const arrived = $derived(entry?.status === 'ok');
	const why = $derived(entry ? explain(entry) : null);

	$effect(() => {
		void round;
		const filter = { tokenId };
		// A rotated token has a history. What was there when the wait began does not count.
		let earlier: Set<string> | null = null;
		const stop = startPolling({
			intervalMs: INTERVAL_MS,
			maxMs: GIVE_UP_MS,
			// the gateway or the network may be restarting; the time limit ends the wait
			maxFailures: Infinity,
			onStopped: () => (stopped = true),
			run: async (signal) => {
				const { entries } = await fetchRequestPage(filter, signal);
				if (!earlier) {
					earlier = new Set(entries.map((e) => e.id));
					return;
				}
				const seen = earlier;
				const latest = entries.find((e) => !seen.has(e.id));
				if (!latest) return;
				if (latest.id !== entry?.id) {
					entry = latest;
					onrequest?.(latest);
				}
				if (latest.status === 'ok') stop();
			}
		});
		return stop;
	});

	function keepWaiting() {
		stopped = false;
		round++;
	}

	const cost = $derived.by(() => {
		if (!entry) return '';
		const kind = costKind(entry);
		if (kind === 'priced') return `, ${formatCost(entry.costUsd ?? 0)}`;
		return kind === 'cached' ? ', cached' : '';
	});
</script>

{#snippet view(request: RequestEntry)}
	<a
		href="{resolve('/app/requests')}?request={encodeURIComponent(request.requestId)}"
		class="font-medium text-primary underline-offset-4 hover:underline"
	>
		View request
	</a>
{/snippet}

<div role="status" class="grid gap-1">
	{#if entry && arrived}
		<p class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
			<StatusMark
				status="normal"
				label="First request: {entry.requestedModel ??
					entry.model ??
					'no model'}, OK, {formatDuration(entry.latencyMs)}{cost}"
			/>
			{@render view(entry)}
		</p>
	{:else}
		{#if entry && why}
			<p class="flex flex-wrap items-baseline gap-x-3 gap-y-1 font-medium">
				<StatusMark status={statusMark(entry).status} label={why.title} />
				{@render view(entry)}
			</p>
			{#if entry.detail !== why.title}
				<p class="pl-[1.125rem] break-words">{entry.detail || 'No reason was recorded.'}</p>
			{/if}
		{/if}
		{#if stopped}
			<p class="flex flex-wrap items-center gap-x-3 gap-y-1">
				{entry ? 'No other request yet.' : 'No request yet.'}
				<Button variant="outline" size="sm" class="border-edge" onclick={keepWaiting}>
					Keep waiting
				</Button>
			</p>
		{:else}
			<p class="text-muted-foreground">
				<StatusMark
					status="pending"
					label={entry ? 'Waiting for the next request…' : 'Waiting for the first request…'}
				/>
			</p>
		{/if}
	{/if}
</div>
