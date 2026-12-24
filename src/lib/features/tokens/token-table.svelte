<script lang="ts">
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { projectColours } from '#lib/components/brand/project-colours.ts';
	import ProjectMark from '#lib/components/brand/project-mark.svelte';
	import DataTable from '#lib/components/data/data-table.svelte';
	import type { Column } from '#lib/components/data/data-table.ts';
	import RelativeTime from '#lib/components/data/relative-time.svelte';
	import RowMenu from '#lib/components/data/row-menu.svelte';
	import ConfirmDialog from '#lib/components/form/confirm-dialog.svelte';
	import SearchInput from '#lib/components/form/search-input.svelte';
	import SelectField from '#lib/components/form/select-field.svelte';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { nextSort, parseSort, sortParams } from '#lib/features/projects/list-url.ts';
	import { setParams } from '#lib/features/shell/url-params.ts';
	import TokenDialogs, { tokenMenu, type TokenTask } from './token-dialogs.svelte';
	import type { TokenDefaults, TokenProject } from './token-form';
	import {
		filterTokens,
		isFiltered,
		NO_FILTER,
		parseTokenFilter,
		sortTokens,
		STATUS_OPTIONS,
		TOKEN_SORT,
		TOKEN_SORT_KEYS,
		tokenFilterParams,
		type StatusFilter,
		type TokenFilter
	} from './token-list';
	import { expiresSoon, nameList, REVOKE_CONSEQUENCE, type TokenRow } from './tokens';

	let {
		tokens,
		projects,
		defaults,
		hideProject = false,
		onnew
	}: {
		tokens: TokenRow[];
		projects: TokenProject[];
		defaults: TokenDefaults;
		/** on the page of one project */
		hideProject?: boolean;
		/** opens the form; left out when the user may not create tokens here */
		onnew?: () => void;
	} = $props();

	// The address is read once and then only written, so typing never waits for it.
	let filter = $state<TokenFilter>(untrack(() => parseTokenFilter(page.url.searchParams)));
	let sort = $state(untrack(() => parseSort(page.url.searchParams, TOKEN_SORT_KEYS, TOKEN_SORT)));
	let picked = $state<string[]>([]);
	let task = $state<TokenTask | null>(null);
	let revoking = $state(false);

	const colours = $derived(projectColours(tokens.map((t) => t.projectName)));
	const withProject = $derived(page.data.showProjects && !hideProject);
	const result = $derived(filterTokens(tokens, filter, page.data.user.id));
	const rows = $derived(sortTokens(result.rows, sort));
	// A filter that hides a row also takes it out of the selection.
	const selection = $derived(rows.filter((t) => t.writable && picked.includes(t.id)));

	const unique = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b));
	const environments = $derived(unique(tokens.map((t) => t.environment)));
	const projectOptions = $derived(
		[...new Map(tokens.map((t) => [t.projectId, t.projectName]))]
			.map(([value, label]) => ({ value, label }))
			.sort((a, b) => a.label.localeCompare(b.label))
	);

	function apply(change: Partial<TokenFilter>) {
		filter = { ...filter, ...change };
		void setParams({ ...tokenFilterParams(filter), ...sortParams(sort, TOKEN_SORT) });
	}

	function sortBy(key: string) {
		sort = nextSort(sort, key);
		apply({});
	}

	const columns: Column<TokenRow>[] = $derived([
		{ key: 'name', label: 'Name', cell: nameCell, sortable: true },
		...(withProject
			? [{ key: 'project', label: 'Project', cell: projectCell, class: 'rows:hidden' }]
			: []),
		{
			key: 'environment',
			label: 'Environment',
			text: (t: TokenRow) => t.environment,
			class: 'rows:hidden'
		},
		{ key: 'lastUsed', label: 'Last used', cell: usedCell, sortable: true },
		{ key: 'expires', label: 'Expires', cell: expiresCell, sortable: true },
		{
			key: 'created',
			label: 'Created',
			cell: createdCell,
			sortable: true,
			class: 'rows:hidden'
		}
	]);
</script>

{#snippet nameCell(t: TokenRow)}
	<div class="flex min-w-0 items-start gap-3">
		{#if t.writable}
			<Checkbox
				class="mt-0.5"
				aria-label="Select {t.name}"
				bind:checked={
					() => picked.includes(t.id),
					(on) => (picked = on ? [...picked, t.id] : picked.filter((id) => id !== t.id))
				}
			/>
		{:else if tokens.some((other) => other.writable)}
			<span class="size-4 shrink-0" aria-hidden="true"></span>
		{/if}
		<div class="min-w-0">
			<a
				href={resolve('/app/tokens/[id]', { id: t.id })}
				class="font-medium break-words underline-offset-4 hover:underline"
			>
				{t.name}
			</a>
			{#if t.status !== 'active'}
				<span class="ml-1.5 text-muted-foreground">
					{t.status === 'expired' ? 'Expired' : 'Revoked'}
				</span>
			{/if}
			<code class="block text-xs break-all text-muted-foreground">{t.display}</code>
		</div>
	</div>
{/snippet}
{#snippet projectCell(t: TokenRow)}
	<div class="flex min-w-0 items-center gap-2.5">
		<ProjectMark name={t.projectName} colour={colours.get(t.projectName)} class="size-5" />
		<a
			href={resolve('/app/projects/[id]', { id: t.projectId })}
			class="min-w-0 break-words underline-offset-4 hover:underline"
		>
			{t.projectName}
		</a>
	</div>
{/snippet}
{#snippet usedCell(t: TokenRow)}<RelativeTime value={t.lastUsedAt} />{/snippet}
{#snippet expiresCell(t: TokenRow)}
	{#if expiresSoon(t)}
		<span class="text-attention-ink"><RelativeTime value={t.expiresAt} />, soon</span>
	{:else}
		<RelativeTime value={t.expiresAt} />
	{/if}
{/snippet}
{#snippet createdCell(t: TokenRow)}
	<RelativeTime value={t.createdAt} />
	<span class="block truncate text-xs text-muted-foreground">
		{t.createdByName ?? 'Deleted account'}
	</span>
{/snippet}

{#if tokens.length === 0}
	<EmptyState
		title="No tokens yet"
		description={onnew
			? 'Apps use a token to call uprox.'
			: 'Ask someone with the Developer role to create one.'}
	>
		{#if onnew}<Button onclick={onnew}>New token</Button>{/if}
	</EmptyState>
{:else}
	<div>
		<div class="mb-4 flex flex-wrap items-center gap-2" role="search">
			<SearchInput
				label="Search tokens"
				placeholder={withProject ? 'Search by name, prefix or project' : 'Search by name or prefix'}
				bind:value={() => filter.q, (q) => apply({ q })}
				class="w-full sm:w-72"
			/>
			<SelectField
				aria-label="Status"
				value={filter.status}
				options={STATUS_OPTIONS}
				onValueChange={(status) => apply({ status: status as StatusFilter })}
				class="w-auto min-w-28"
			/>
			{#if withProject && projectOptions.length > 1}
				<SelectField
					aria-label="Project"
					value={filter.project}
					options={[{ value: '', label: 'All projects' }, ...projectOptions]}
					onValueChange={(project) => apply({ project })}
					class="w-auto max-w-52 min-w-32"
				/>
			{/if}
			{#if environments.length > 1}
				<SelectField
					aria-label="Environment"
					value={filter.environment}
					options={[
						{ value: '', label: 'All environments' },
						...environments.map((e) => ({ value: e, label: e }))
					]}
					onValueChange={(environment) => apply({ environment })}
					class="w-auto max-w-52 min-w-36"
				/>
			{/if}
			<label class="flex min-h-9 items-center gap-2 px-1 pointer-coarse:min-h-11">
				<Checkbox bind:checked={() => filter.mine, (mine) => apply({ mine })} />
				Created by me
			</label>
			{#if isFiltered(filter)}
				<Button variant="ghost" onclick={() => apply(NO_FILTER)}>Clear filters</Button>
			{/if}
		</div>

		<DataTable
			caption="Tokens"
			{columns}
			{rows}
			rowKey={(t) => t.id}
			{sort}
			onSort={sortBy}
			collapse="md"
			tall
		>
			{#snippet actions(t)}
				<RowMenu name={t.name} actions={tokenMenu(t, (next) => (task = next))} />
			{/snippet}
			{#snippet empty()}
				<div class="flex flex-wrap items-center gap-3 border-t py-6">
					<p>Nothing matches these filters.</p>
					{#if isFiltered(filter)}
						<Button
							variant="outline"
							size="sm"
							class="border-edge"
							onclick={() => apply(NO_FILTER)}
						>
							Clear filters
						</Button>
					{/if}
				</div>
			{/snippet}
		</DataTable>

		{#if result.hiddenRevoked > 0}
			<p class="mt-3 flex flex-wrap items-center gap-x-2 text-muted-foreground">
				{result.hiddenRevoked} revoked {result.hiddenRevoked === 1 ? 'token' : 'tokens'} hidden
				<Button variant="link" size="sm" class="px-1" onclick={() => apply({ status: 'all' })}>
					Show
				</Button>
			</p>
		{/if}

		{#if selection.length > 0}
			<div
				class="sticky bottom-0 z-20 mt-3 flex flex-wrap items-center gap-2 border-t bg-background py-3"
			>
				<p class="mr-auto font-medium tabular-nums" role="status">{selection.length} selected</p>
				<Button variant="ghost" onclick={() => (picked = [])}>Clear</Button>
				<Button variant="destructive" onclick={() => (revoking = true)}>Revoke…</Button>
			</div>
		{/if}
	</div>
{/if}

<TokenDialogs bind:task {projects} {defaults} />

<ConfirmDialog
	bind:open={revoking}
	title={selection.length === 1
		? `Revoke ${selection[0]?.name}?`
		: `Revoke ${selection.length} tokens?`}
	description={selection.length === 1
		? REVOKE_CONSEQUENCE
		: `${nameList(selection.map((t) => t.name))}. ${REVOKE_CONSEQUENCE}`}
	actionLabel={selection.length === 1 ? 'Revoke token' : 'Revoke tokens'}
	action="/app/tokens?/revoke"
	onDone={() => {
		toast(picked.length === 1 ? 'Token revoked' : 'Tokens revoked');
		picked = [];
	}}
>
	{#snippet fields()}
		{#each selection as t (t.id)}<input type="hidden" name="id" value={t.id} />{/each}
	{/snippet}
</ConfirmDialog>
