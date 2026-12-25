<script lang="ts">
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { m } from '#lib/paraglide/messages.js';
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
		statusOptions,
		TOKEN_SORT,
		TOKEN_SORT_KEYS,
		tokenFilterParams,
		type StatusFilter,
		type TokenFilter
	} from './token-list';
	import { expiresSoon, nameList, revokeConsequence, type TokenRow } from './tokens';
	import { aroundSlot, SLOT } from '#lib/i18n.ts';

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
	const statuses = statusOptions();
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
		{ key: 'name', label: m.tokens_column_name(), cell: nameCell, sortable: true },
		...(withProject
			? [
					{
						key: 'project',
						label: m.tokens_column_project(),
						cell: projectCell,
						class: 'rows:hidden'
					}
				]
			: []),
		{
			key: 'environment',
			label: m.tokens_column_environment(),
			text: (t: TokenRow) => t.environment,
			class: 'rows:hidden'
		},
		{ key: 'lastUsed', label: m.tokens_column_last_used(), cell: usedCell, sortable: true },
		{ key: 'expires', label: m.tokens_column_expires(), cell: expiresCell, sortable: true },
		{
			key: 'created',
			label: m.tokens_column_created(),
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
				aria-label={m.tokens_select_token({ name: t.name })}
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
					{t.status === 'expired' ? m.tokens_status_expired() : m.tokens_status_revoked()}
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
		{@const [before, after] = aroundSlot(m.tokens_meta_expires_soon({ time: SLOT }))}
		<span class="text-attention-ink">{before}<RelativeTime value={t.expiresAt} />{after}</span>
	{:else}
		<RelativeTime value={t.expiresAt} />
	{/if}
{/snippet}
{#snippet createdCell(t: TokenRow)}
	<RelativeTime value={t.createdAt} />
	<span class="block truncate text-xs text-muted-foreground">
		{t.createdByName ?? m.tokens_deleted_account()}
	</span>
{/snippet}

{#if tokens.length === 0}
	<EmptyState
		title={m.tokens_no_tokens()}
		description={onnew ? m.tokens_no_tokens_hint() : m.tokens_no_tokens_hint_readonly()}
	>
		{#if onnew}<Button onclick={onnew}>{m.nav_new_token()}</Button>{/if}
	</EmptyState>
{:else}
	<div>
		<div class="mb-4 flex flex-wrap items-center gap-2" role="search">
			<SearchInput
				label={m.tokens_search_label()}
				placeholder={withProject
					? m.tokens_search_placeholder_project()
					: m.tokens_search_placeholder()}
				bind:value={() => filter.q, (q) => apply({ q })}
				class="w-full sm:w-72"
			/>
			<SelectField
				aria-label={m.tokens_status_label()}
				value={filter.status}
				options={statuses}
				onValueChange={(status) => apply({ status: status as StatusFilter })}
				class="w-auto min-w-28"
			/>
			{#if withProject && projectOptions.length > 1}
				<SelectField
					aria-label={m.tokens_column_project()}
					value={filter.project}
					options={[{ value: '', label: m.tokens_all_projects() }, ...projectOptions]}
					onValueChange={(project) => apply({ project })}
					class="w-auto max-w-52 min-w-32"
				/>
			{/if}
			{#if environments.length > 1}
				<SelectField
					aria-label={m.tokens_column_environment()}
					value={filter.environment}
					options={[
						{ value: '', label: m.tokens_all_environments() },
						...environments.map((e) => ({ value: e, label: e }))
					]}
					onValueChange={(environment) => apply({ environment })}
					class="w-auto max-w-52 min-w-36"
				/>
			{/if}
			<label class="flex min-h-9 items-center gap-2 px-1 pointer-coarse:min-h-11">
				<Checkbox bind:checked={() => filter.mine, (mine) => apply({ mine })} />
				{m.tokens_created_by_me()}
			</label>
			{#if isFiltered(filter)}
				<Button variant="ghost" onclick={() => apply(NO_FILTER)}>{m.tokens_clear_filters()}</Button>
			{/if}
		</div>

		<DataTable
			caption={m.tokens_caption()}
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
					<p>{m.tokens_nothing_matches()}</p>
					{#if isFiltered(filter)}
						<Button
							variant="outline"
							size="sm"
							class="border-edge"
							onclick={() => apply(NO_FILTER)}
						>
							{m.tokens_clear_filters()}
						</Button>
					{/if}
				</div>
			{/snippet}
		</DataTable>

		{#if result.hiddenRevoked > 0}
			<p class="mt-3 flex flex-wrap items-center gap-x-2 text-muted-foreground">
				{m.tokens_hidden_revoked({ count: result.hiddenRevoked })}
				<Button variant="link" size="sm" class="px-1" onclick={() => apply({ status: 'all' })}>
					{m.tokens_show()}
				</Button>
			</p>
		{/if}

		{#if selection.length > 0}
			<div
				class="sticky bottom-0 z-20 mt-3 flex flex-wrap items-center gap-2 border-t bg-background py-3"
			>
				<p class="mr-auto font-medium tabular-nums" role="status">
					{m.tokens_selected({ count: selection.length })}
				</p>
				<Button variant="ghost" onclick={() => (picked = [])}>{m.tokens_clear()}</Button>
				<Button variant="destructive" onclick={() => (revoking = true)}>
					{m.tokens_menu_revoke()}
				</Button>
			</div>
		{/if}
	</div>
{/if}

<TokenDialogs bind:task {projects} {defaults} />

<ConfirmDialog
	bind:open={revoking}
	title={selection.length === 1
		? m.tokens_revoke_title({ name: selection[0]?.name ?? '' })
		: m.tokens_revoke_many_title({ count: selection.length })}
	description={selection.length === 1
		? revokeConsequence()
		: m.tokens_revoke_many_description({
				names: nameList(selection.map((t) => t.name)),
				consequence: revokeConsequence()
			})}
	actionLabel={selection.length === 1 ? m.tokens_revoke_token() : m.tokens_revoke_tokens()}
	action="/app/tokens?/revoke"
	onDone={() => {
		toast(picked.length === 1 ? m.tokens_revoked_toast() : m.tokens_revoked_many_toast());
		picked = [];
	}}
>
	{#snippet fields()}
		{#each selection as t (t.id)}<input type="hidden" name="id" value={t.id} />{/each}
	{/snippet}
</ConfirmDialog>
