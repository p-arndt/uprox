<script lang="ts">
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import type { AuditEntry } from '#lib/server/audit-queries.ts';
	import { actionLabel } from '#lib/audit-view.ts';
	import { isGatewayAction } from '#lib/events.ts';
	import {
		formatCount,
		formatDateTime,
		formatDuration,
		formatUsd,
		formatUsdRate,
		relativeTime
	} from '#lib/format.ts';
	import { LONG_CONTEXT_MIN_PROMPT_TOKENS } from '#lib/features/pricing/pricing.ts';
	import { TONE_DOT, TONE_TEXT, parseDenial, statusTone } from '#lib/features/requests/status.ts';

	// The request in full, opened from the table. Everything here comes from one
	// audit row and its rate card; nothing is fetched on the client.

	let {
		entry,
		requested,
		onClose
	}: {
		entry: AuditEntry | null;
		/** `?req=` is set; with no entry this means the row is not visible or does not exist */
		requested: boolean;
		onClose: () => void;
	} = $props();

	const open = $derived(requested);
	const tone = $derived(entry ? statusTone(entry) : 'neutral');
	const denial = $derived(entry?.status === 'deny' ? parseDenial(entry.detail) : null);
	const isHit = $derived(entry ? entry.savedUsd != null || entry.savedInputTokens != null : false);
	const savedTokens = $derived(
		entry ? (entry.savedInputTokens ?? 0) + (entry.savedOutputTokens ?? 0) : 0
	);

	const responseCache = $derived.by(() => {
		if (!entry) return '';
		if (entry.status === 'deny') return 'Not reached, the request was denied';
		if (isHit) {
			return `Hit, saved ${formatUsd(entry.savedUsd)} and ${formatCount(savedTokens)} tokens`;
		}
		if (entry.status === 'error') return 'Not cached, the upstream call failed';
		return isGatewayAction(entry.action) ? 'Miss, sent to the provider' : 'Not applicable';
	});

	const providerCache = $derived.by(() => {
		if (!entry || entry.inputTokens == null) return 'No token counts reported';
		const cached = entry.providerCachedTokens ?? 0;
		if (cached <= 0) return 'No read from the provider prompt cache';
		return `${formatCount(cached)} of ${formatCount(entry.inputTokens)} input tokens read from the provider prompt cache`;
	});

	const rateCard = $derived(entry?.rateCard ?? null);
	const costUsd = $derived(entry?.costUsd ? Number(entry.costUsd) : null);
	const billingLabel = $derived(
		rateCard?.tier === 'long'
			? `Long-context card, prompt of ${formatCount(rateCard.longContextFromTokens ?? LONG_CONTEXT_MIN_PROMPT_TOKENS)} tokens or more`
			: 'Standard card'
	);

	const usageRows = $derived(
		entry
			? [
					{ label: 'Input', value: entry.inputTokens },
					{ label: 'Cached read', value: entry.providerCachedTokens },
					{ label: 'Cache write', value: entry.cacheWriteTokens },
					{ label: 'Output', value: entry.outputTokens }
				]
			: []
	);

	const absolute = $derived(entry ? formatDateTime(entry.createdAt) : '');
</script>

<Sheet.Root {open} onOpenChange={(next) => !next && onClose()}>
	<Sheet.Content class="w-full gap-0 overflow-y-auto p-0 sm:max-w-lg">
		{#if entry}
			<Sheet.Header class="space-y-2 border-b p-5">
				<div class="flex items-center gap-2 mono-data text-xs {TONE_TEXT[tone]}">
					<span class="size-1.5 rounded-full {TONE_DOT[tone]}" aria-hidden="true"></span>
					<span>{entry.statusCode ?? entry.status}</span>
					<span class="text-muted-foreground"
						>· {entry.status === 'deny' ? 'denied' : entry.status}</span
					>
				</div>
				<Sheet.Title class="font-display text-xl display-type"
					>{actionLabel(entry.action)}</Sheet.Title
				>
				<Sheet.Description class="mono-data text-xs" title={absolute}>
					{absolute} · {relativeTime(entry.createdAt)}
				</Sheet.Description>
			</Sheet.Header>

			<div class="space-y-6 p-5 text-sm">
				<section aria-labelledby="drawer-decision">
					<h3 id="drawer-decision" class="mb-2 text-xs font-medium text-muted-foreground">
						Decision
					</h3>
					{#if denial}
						<p class="font-medium text-destructive">
							Denied by {denial.level.toLowerCase()}
						</p>
						<p class="mt-1 text-muted-foreground">{denial.reason}</p>
					{:else if entry.status === 'error'}
						<p class="font-medium text-destructive">Failed</p>
						{#if entry.detail}<p class="mt-1 text-muted-foreground">{entry.detail}</p>{/if}
					{:else}
						<p class="font-medium">Allowed</p>
						{#if entry.detail}<p class="mt-1 mono-data text-xs text-muted-foreground">
								{entry.detail}
							</p>{/if}
					{/if}
				</section>

				<section aria-labelledby="drawer-tokens">
					<h3 id="drawer-tokens" class="mb-2 text-xs font-medium text-muted-foreground">Tokens</h3>
					<dl class="divide-y rounded-xl border">
						{#each usageRows as row (row.label)}
							<div class="flex items-baseline justify-between px-3 py-2">
								<dt class="text-muted-foreground">{row.label}</dt>
								<dd class="mono-data tabular-nums">
									{row.value == null ? '—' : formatCount(row.value)}
								</dd>
							</div>
						{/each}
						{#if isHit}
							<div class="flex items-baseline justify-between px-3 py-2">
								<dt class="text-muted-foreground">Saved by response cache</dt>
								<dd class="mono-data tabular-nums">{formatCount(savedTokens)}</dd>
							</div>
						{/if}
					</dl>
				</section>

				<section aria-labelledby="drawer-cost">
					<h3 id="drawer-cost" class="mb-2 text-xs font-medium text-muted-foreground">Cost</h3>
					<div class="flex items-baseline justify-between">
						<span class="text-muted-foreground">Billed</span>
						<span class="mono-data text-base tabular-nums">
							{costUsd != null ? formatUsd(costUsd) : denial ? 'Not billed' : '—'}
						</span>
					</div>
					{#if rateCard}
						<div class="mt-3 rounded-xl border p-3">
							<p class="text-xs text-muted-foreground">
								Rate card for <span class="mono-data">{rateCard.model}</span>, {billingLabel.toLowerCase()}
							</p>
							<ul class="mt-2 space-y-1.5">
								{#each rateCard.lines as line (line.key)}
									{#if line.tokens > 0}
										<li class="flex items-baseline justify-between gap-3 text-xs">
											<span class="text-muted-foreground">{line.label}</span>
											<span class="mono-data tabular-nums">
												{formatCount(line.tokens)} × {formatUsdRate(line.rate)}/M = {formatUsd(
													line.usd
												)}
											</span>
										</li>
									{/if}
								{/each}
							</ul>
							<p class="mt-2 flex justify-between border-t pt-2 text-xs">
								<span class="text-muted-foreground">At today's rate card</span>
								<span class="mono-data tabular-nums">{formatUsd(rateCard.recalculatedUsd)}</span>
							</p>
						</div>
					{:else if entry.model && entry.inputTokens == null && !denial}
						<p class="mt-2 text-xs text-muted-foreground">
							No token counts were reported, so there is no rate calculation.
						</p>
					{/if}
				</section>

				<section aria-labelledby="drawer-cache">
					<h3 id="drawer-cache" class="mb-2 text-xs font-medium text-muted-foreground">Cache</h3>
					<dl class="space-y-2 text-xs">
						<div>
							<dt class="text-muted-foreground">uprox response cache</dt>
							<dd class="mt-0.5">{responseCache}</dd>
						</div>
						<div>
							<dt class="text-muted-foreground">Provider prompt cache</dt>
							<dd class="mt-0.5">{providerCache}</dd>
						</div>
					</dl>
				</section>

				<section aria-labelledby="drawer-timing">
					<h3 id="drawer-timing" class="mb-2 text-xs font-medium text-muted-foreground">
						Timing and routing
					</h3>
					<dl class="space-y-2 text-xs">
						<div class="flex justify-between gap-3">
							<dt class="text-muted-foreground">Latency</dt>
							<dd class="mono-data tabular-nums">{formatDuration(entry.latencyMs)}</dd>
						</div>
						<div class="flex justify-between gap-3">
							<dt class="text-muted-foreground">Provider</dt>
							<dd>{entry.provider ?? '—'}</dd>
						</div>
						<div class="flex justify-between gap-3">
							<dt class="text-muted-foreground">Model</dt>
							<dd class="mono-data">{entry.model ?? '—'}</dd>
						</div>
						<div class="flex justify-between gap-3">
							<dt class="text-muted-foreground">Project</dt>
							<dd>
								{#if entry.projectId && entry.projectName}
									<a
										class="underline-offset-4 hover:underline"
										href="/app/projects/{entry.projectId}">{entry.projectName}</a
									>
									{#if entry.environmentName}<span class="text-muted-foreground">
											/ {entry.environmentName}</span
										>{/if}
								{:else}
									—
								{/if}
							</dd>
						</div>
						<div class="flex justify-between gap-3">
							<dt class="text-muted-foreground">Token</dt>
							<dd>
								{#if entry.tokenId && entry.tokenName}
									<a class="underline-offset-4 hover:underline" href="/app/tokens/{entry.tokenId}"
										>{entry.tokenName}</a
									>
								{:else}
									—
								{/if}
							</dd>
						</div>
						<div class="flex justify-between gap-3">
							<dt class="text-muted-foreground">IP</dt>
							<dd class="mono-data">{entry.ip ?? '—'}</dd>
						</div>
						<div class="flex justify-between gap-3">
							<dt class="text-muted-foreground">Request ID</dt>
							<dd class="mono-data break-all">{entry.id}</dd>
						</div>
					</dl>
				</section>

				{#if entry.logBodies}
					<section aria-labelledby="drawer-bodies">
						<h3 id="drawer-bodies" class="mb-2 text-xs font-medium text-muted-foreground">
							Prompt and response
						</h3>
						<div class="rounded-xl border border-dashed p-4 text-xs text-muted-foreground">
							Bodies will appear here.
						</div>
					</section>
				{/if}
			</div>
		{:else}
			<Sheet.Header class="border-b p-5">
				<Sheet.Title class="font-display text-xl display-type">Request not found</Sheet.Title>
				<Sheet.Description>
					This request does not exist, or your role cannot see it.
				</Sheet.Description>
			</Sheet.Header>
		{/if}
	</Sheet.Content>
</Sheet.Root>
