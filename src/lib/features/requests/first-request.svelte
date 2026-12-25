<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { resolve } from '$app/paths';
	import StatusMark from '#lib/components/data/status-mark.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { formatDuration } from '#lib/format.ts';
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

	const arrivedLabel = $derived.by(() => {
		if (!entry) return '';
		const model = entry.requestedModel ?? entry.model ?? m.requests_no_model();
		const duration = formatDuration(entry.latencyMs);
		const kind = costKind(entry);
		if (kind === 'priced') {
			return m.requests_first_ok_cost({ model, duration, cost: formatCost(entry.costUsd ?? 0) });
		}
		return kind === 'cached'
			? m.requests_first_ok_cached({ model, duration })
			: m.requests_first_ok({ model, duration });
	});
</script>

{#snippet view(request: RequestEntry)}
	<a
		href="{resolve('/app/requests')}?request={encodeURIComponent(request.requestId)}"
		class="font-medium text-primary underline-offset-4 hover:underline"
	>
		{m.requests_view()}
	</a>
{/snippet}

<div role="status" class="grid gap-1">
	{#if entry && arrived}
		<p class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
			<StatusMark status="normal" label={arrivedLabel} />
			{@render view(entry)}
		</p>
	{:else}
		{#if entry && why}
			<p class="flex flex-wrap items-baseline gap-x-3 gap-y-1 font-medium">
				<StatusMark status={statusMark(entry).status} label={why.title} />
				{@render view(entry)}
			</p>
			{#if entry.detail !== why.title}
				<p class="pl-5 break-words">{entry.detail || m.requests_no_reason()}</p>
			{/if}
		{/if}
		{#if stopped}
			<p class="flex flex-wrap items-center gap-x-3 gap-y-1">
				{entry ? m.requests_no_other_yet() : m.requests_no_request_yet()}
				<Button variant="outline" size="sm" class="border-edge" onclick={keepWaiting}>
					{m.requests_keep_waiting()}
				</Button>
			</p>
		{:else}
			<p class="text-muted-foreground">
				<StatusMark
					status="pending"
					label={entry ? m.requests_waiting_next() : m.requests_waiting_first()}
				/>
			</p>
		{/if}
	{/if}
</div>
