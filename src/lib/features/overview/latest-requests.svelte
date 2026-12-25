<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { resolve } from '$app/paths';
	import ModelMark from '#lib/components/brand/model-mark.svelte';
	import RelativeTime from '#lib/components/data/relative-time.svelte';
	import StatusMark from '#lib/components/data/status-mark.svelte';
	import { fetchRequestPage } from '#lib/features/requests/fetch-page.ts';
	import { explain, statusMark } from '#lib/features/requests/outcome.ts';
	import RequestCost from '#lib/features/requests/request-cost.svelte';
	import type { RequestEntry } from '#lib/features/requests/types.ts';
	import { formatCount, formatDuration } from '#lib/format.ts';
	import type { Second, Selection } from './usage-cells';

	let {
		rows,
		second,
		selection
	}: {
		rows: RequestEntry[];
		second: Second;
		/** limits the list like the rest of the page */
		selection: Selection | null;
	} = $props();

	const COUNT = 7;
	let found = $state.raw<{ for: Selection; rows: RequestEntry[] | null } | null>(null);

	$effect(() => {
		const wanted = selection;
		if (!wanted) return;
		const aborter = new AbortController();
		const filter =
			wanted.by === 'model'
				? { q: wanted.key }
				: second === 'project'
					? { projectId: wanted.key }
					: { tokenId: wanted.key };
		fetchRequestPage(filter, aborter.signal).then(
			({ entries }) => {
				// the search also finds names that only contain this one
				const own = entries.filter((e) => wanted.by !== 'model' || e.model === wanted.key);
				found = { for: wanted, rows: own.slice(0, COUNT) };
			},
			() => {
				if (!aborter.signal.aborted) found = { for: wanted, rows: null };
			}
		);
		return () => aborter.abort();
	});

	const answer = $derived(selection && found?.for === selection ? found : null);
	const busy = $derived(selection !== null && !answer);
	const shown = $derived(answer ? answer.rows : rows);

	const sizeOf = (e: RequestEntry) =>
		e.inputTokens === null && e.outputTokens === null
			? m.overview_no_tokens_used()
			: m.overview_tokens_used({
					shown: formatCount((e.inputTokens ?? 0) + (e.outputTokens ?? 0))
				});
</script>

<div class="transition-opacity {busy ? 'opacity-50' : ''}" aria-busy={busy}>
	{#if shown === null}
		<p role="alert">{m.overview_latest_failed()}</p>
	{:else if shown.length === 0}
		<p class="text-muted-foreground">
			{selection ? m.overview_latest_none() : m.requests_none_yet()}
		</p>
	{:else}
		<ul>
			{#each shown as entry (entry.id)}
				{const from = $derived(
					second === 'project'
						? (entry.projectName ?? m.request_project_deleted())
						: (entry.tokenName ?? m.request_token_deleted())
				)}
				{const model = $derived(entry.model ?? entry.requestedModel)}
				<li class="group/row relative isolate flex min-h-16 items-center gap-3.5 border-b py-2">
					<ModelMark model={model ?? entry.provider} class="size-10" />
					<span class="min-w-0 flex-1">
						<a
							href="{resolve('/app/requests')}?request={encodeURIComponent(entry.requestId)}"
							data-sveltekit-preload-data={false}
							class="block truncate text-base before:absolute before:-inset-x-2.5 before:inset-y-0 before:-z-10 before:rounded-xl group-hover/row:before:bg-muted/60 after:absolute after:inset-0"
						>
							<span class="font-medium">{from}</span>
							<span class="text-muted-foreground">{m.overview_to()}</span>
							{model ?? m.requests_no_model()}
						</a>
						<span class="block truncate text-muted-foreground">
							{#if entry.status === 'ok'}
								{sizeOf(entry)}
							{:else}
								<StatusMark
									status={statusMark(entry).status}
									label={explain(entry)?.title ?? statusMark(entry).label}
								/>
							{/if}
						</span>
					</span>
					<span class="w-20 text-right text-muted-foreground tabular-nums max-sm:hidden">
						{formatDuration(entry.latencyMs)}
					</span>
					<span class="min-w-20 text-right text-base font-medium"><RequestCost {entry} /></span>
					<span class="w-28 text-right text-muted-foreground max-sm:hidden">
						<RelativeTime value={entry.createdAt} />
					</span>
				</li>
			{/each}
		</ul>
	{/if}
</div>
