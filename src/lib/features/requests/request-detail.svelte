<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import type { Snippet } from 'svelte';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import CopyButton from '#lib/components/data/copy-button.svelte';
	import SkeletonLines from '#lib/components/data/skeleton-lines.svelte';
	import StatusMark from '#lib/components/data/status-mark.svelte';
	import { requestLabel } from '#lib/request-view.ts';
	import { statusMark } from './outcome';
	import RequestFacts from './request-facts.svelte';
	import RequestReason from './request-reason.svelte';
	import type { RequestRules } from './rules';
	import type { RequestEntry } from './types';

	let {
		requestId,
		entry,
		rules,
		failed = false,
		heading,
		onretry
	}: {
		requestId: string;
		/** undefined while it loads, null when nothing was found */
		entry: RequestEntry | null | undefined;
		rules: { value: RequestRules | null; failed: boolean } | undefined;
		failed?: boolean;
		/** renders the title, because a sheet needs its own title element */
		heading: Snippet<[string]>;
		onretry: () => void;
	} = $props();

	const mark = $derived(entry ? statusMark(entry) : null);
</script>

<div class="grid gap-5">
	<header class="grid gap-1.5 pr-10">
		{@render heading(
			entry ? requestLabel(entry.endpoint, entry.route) : m.request_heading_fallback()
		)}
		{#if entry && mark}
			<p class="flex flex-wrap items-baseline gap-x-4 gap-y-1">
				<StatusMark status={mark.status} label={mark.label} />
				<time datetime={new Date(entry.createdAt).toISOString()} class="text-muted-foreground">
					{new Date(entry.createdAt).toLocaleString(getLocale(), {
						dateStyle: 'medium',
						timeStyle: 'medium'
					})}
				</time>
			</p>
		{/if}
		<p class="flex min-w-0 items-center gap-1">
			<span class="sr-only">{m.request_id_label()}</span>
			<code class="min-w-0 text-xs break-all text-muted-foreground">{requestId}</code>
			<CopyButton text={requestId} label={m.request_copy_id()} />
		</p>
	</header>

	{#if failed}
		<p role="alert">{m.request_load_failed()}</p>
	{:else if entry === undefined}
		<SkeletonLines lines={12} />
	{:else if entry === null}
		<p>{m.request_not_found()}</p>
	{:else}
		{#if entry.status !== 'ok'}
			<div class="border-t pt-4"><RequestReason {entry} {rules} {onretry} /></div>
		{/if}
		<RequestFacts {entry} />
	{/if}
</div>
