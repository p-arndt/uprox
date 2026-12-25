<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { resolve } from '$app/paths';
	import ModelMark from '#lib/components/brand/model-mark.svelte';
	import RelativeTime from '#lib/components/data/relative-time.svelte';
	import StatusMark from '#lib/components/data/status-mark.svelte';
	import { formatCount, formatDuration } from '#lib/format.ts';
	import { resolvedModel, statusMark } from './outcome';
	import RequestCost from './request-cost.svelte';
	import type { RequestEntry } from './types';

	// A table of its own instead of DataTable: a refused or failed request has its reason on a
	// second line across the full width.
	let {
		rows,
		showProjects,
		compact = false,
		hideToken = false,
		busy = false,
		selected,
		hrefFor = (entry) =>
			`${resolve('/app/requests')}?request=${encodeURIComponent(entry.requestId)}`,
		onmove,
		onreopen
	}: {
		rows: RequestEntry[];
		showProjects: boolean;
		/** leaves out token counts and duration */
		compact?: boolean;
		/** for the page of one token */
		hideToken?: boolean;
		busy?: boolean;
		/** request id of the row whose details are open */
		selected?: string | null;
		hrefFor?: (entry: RequestEntry) => string;
		/** the arrow keys moved to this row while details are open */
		onmove?: (entry: RequestEntry) => void;
		/** the open row was chosen again */
		onreopen?: () => void;
	} = $props();

	const REASON_LENGTH = 160;
	const columns = $derived([
		{ key: 'time', label: m.requests_col_time(), class: 'w-28' },
		{ key: 'status', label: m.requests_col_status(), class: 'w-32' },
		{ key: 'model', label: m.requests_col_model(), class: '' },
		...(hideToken ? [] : [{ key: 'token', label: m.requests_col_token(), class: '' }]),
		...(compact ? [] : [{ key: 'tokens', label: m.requests_col_tokens(), class: 'text-right' }]),
		{ key: 'cost', label: m.requests_col_cost(), class: 'text-right' },
		...(compact ? [] : [{ key: 'duration', label: m.requests_col_duration(), class: 'text-right' }])
	]);

	function reason(entry: RequestEntry): string | null {
		if (entry.status === 'ok' || !entry.detail) return null;
		return entry.detail.length > REASON_LENGTH
			? `${entry.detail.slice(0, REASON_LENGTH).trimEnd()}…`
			: entry.detail;
	}

	let root = $state<HTMLElement>();

	function onkeydown(event: KeyboardEvent) {
		const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
		if (!step || !root) return;
		const links = [...root.querySelectorAll<HTMLAnchorElement>('a[data-request]')];
		const at = links.indexOf(document.activeElement as HTMLAnchorElement);
		if (at < 0) return;
		event.preventDefault();
		const entry = rows[at + step];
		if (!entry) return;
		links[at + step]?.focus();
		if (selected) onmove?.(entry);
	}

	function onclick(event: MouseEvent, entry: RequestEntry) {
		if (!onreopen || entry.requestId !== selected || event.metaKey || event.ctrlKey) return;
		event.preventDefault();
		onreopen();
	}

	const HEAD =
		'sticky top-(--shell-top) z-20 h-9 bg-background px-3 font-normal whitespace-nowrap text-muted-foreground shadow-[inset_0_-1px_var(--rule)] first:pl-0 last:pr-0';
	const CELL =
		'px-3 pt-2.5 align-top first:pl-0 last:pr-0 rows:block rows:min-w-0 rows:p-0 rows:text-left';
	const HIGHLIGHT =
		'before:absolute before:-inset-x-3 before:inset-y-0 before:-z-10 before:rounded-lg group-hover/row:before:bg-muted';
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="@container/table" data-collapse="md" bind:this={root} {onkeydown}>
	<!-- display: block and grid remove the implied roles, so they are spelled out. -->
	<!-- svelte-ignore a11y_no_redundant_roles -->
	<table
		role="table"
		class="w-full transition-opacity rows:block {busy ? 'opacity-60' : ''}"
		aria-busy={busy}
	>
		<caption class="sr-only">{m.requests_caption()}</caption>
		<thead role="rowgroup" class="rows:sr-only">
			<tr role="row">
				{#each columns as column (column.key)}
					<th role="columnheader" scope="col" class="{HEAD} text-left {column.class}">
						{column.label}
					</th>
				{/each}
			</tr>
		</thead>
		{#each rows as entry (entry.id)}
			{const mark = $derived(statusMark(entry))}
			{const sentAs = $derived(resolvedModel(entry))}
			{const why = $derived(reason(entry))}
			{const open = $derived(entry.requestId === selected)}
			<!-- Each request is a row group, so its second line shares the hover and the link. -->
			<tbody role="rowgroup" class="group/row relative z-0 border-b rows:block rows:py-2.5">
				<tr
					role="row"
					class="rows:grid rows:grid-cols-[minmax(0,1fr)_auto] rows:gap-x-4 rows:gap-y-1"
				>
					<td
						role="cell"
						class="{CELL} {HIGHLIGHT} {open ? 'before:bg-muted' : ''} rows:order-4 rows:text-right!"
					>
						<!-- eslint-disable svelte/no-navigation-without-resolve -- hrefFor returns resolved paths -->
						<a
							href={hrefFor(entry)}
							data-request={entry.requestId}
							data-sveltekit-reset={false}
							data-sveltekit-preload-data={false}
							aria-current={open ? 'true' : undefined}
							onclick={(event) => onclick(event, entry)}
							class="after:absolute after:inset-0 rows:text-muted-foreground"
						>
							<RelativeTime value={entry.createdAt} /><span class="sr-only">
								{entry.requestedModel
									? m.requests_row_request_to({ model: entry.requestedModel })
									: m.requests_row_request()}
							</span>
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					</td>
					<td role="cell" class="{CELL} whitespace-nowrap rows:order-3">
						<StatusMark status={mark.status} label={mark.label} />
					</td>
					<td role="cell" class="{CELL} max-w-0 min-w-44 rows:order-1 rows:max-w-none">
						<span class="flex min-w-0 items-start gap-2.5">
							<ModelMark
								model={entry.model ?? entry.requestedModel ?? entry.provider}
								class="size-5 rounded-md"
							/>
							<span class="block min-w-0 flex-1">
								<span class="block truncate" title={entry.requestedModel}>
									{entry.requestedModel ?? entry.model ?? '—'}
								</span>
								{#if sentAs}
									<span class="block truncate text-xs text-muted-foreground" title={sentAs}>
										→ {sentAs}
									</span>
								{/if}
							</span>
						</span>
					</td>
					{#if !hideToken}
						<td role="cell" class="{CELL} max-w-0 min-w-36 rows:hidden">
							<span class="block truncate" title={entry.tokenName}>
								{entry.tokenName ?? m.request_token_deleted()}
							</span>
							{#if showProjects}
								<span class="block truncate text-xs text-muted-foreground">
									{entry.projectName ?? m.request_project_deleted()}
								</span>
							{/if}
						</td>
					{/if}
					{#if !compact}
						<td role="cell" class="{CELL} text-right whitespace-nowrap tabular-nums rows:hidden">
							{#if entry.inputTokens === null && entry.outputTokens === null}
								<span class="text-muted-foreground">
									<span aria-hidden="true">—</span><span class="sr-only">
										{m.requests_no_tokens()}
									</span>
								</span>
							{:else}
								{formatCount(entry.inputTokens)}
								<span class="text-muted-foreground">→</span>
								{formatCount(entry.outputTokens)}
							{/if}
						</td>
					{/if}
					<td role="cell" class="{CELL} text-right whitespace-nowrap rows:order-2 rows:text-right!">
						<RequestCost {entry} />
					</td>
					{#if !compact}
						<td role="cell" class="{CELL} text-right whitespace-nowrap tabular-nums rows:hidden">
							{formatDuration(entry.latencyMs)}
						</td>
					{/if}
				</tr>
				<tr role="row" class="rows:block">
					<td role="cell" colspan={columns.length} class="pb-2.5 rows:block rows:p-0">
						{#if why}
							<p class="pt-1 break-words text-muted-foreground">{why}</p>
						{/if}
					</td>
				</tr>
			</tbody>
		{/each}
	</table>
</div>
