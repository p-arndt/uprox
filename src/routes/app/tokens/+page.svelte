<script lang="ts">
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { refreshAll, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import SearchInput from '#lib/components/form/search-input.svelte';
	import SortableHeader from '#lib/components/form/sortable-header.svelte';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import TokenRow from '#lib/features/tokens/components/token-row.svelte';
	import CreateTokenDialog from '#lib/features/tokens/components/create-token-dialog.svelte';
	import EditTokenDialog, {
		type EditTokenValues
	} from '#lib/features/tokens/components/edit-token-dialog.svelte';
	import SecretDialog from '#lib/features/tokens/components/secret-dialog.svelte';
	import { tokenStats, type RevealedSecret, type Token } from '#lib/features/tokens/tokens.ts';
	import {
		actionToast,
		dialogMessage,
		withoutSearchParam,
		type TokenAction
	} from '#lib/features/tokens/action-feedback.ts';
	import { inlineLimitsFromRow } from '#lib/features/templates/inline-limits.ts';
	import { SANDBOX_CHOICE } from '#lib/features/tokens/token-helpers.ts';
	import {
		GROUPING_OPTIONS,
		STATUS_FILTER_OPTIONS,
		TOKEN_SORTERS,
		groupTokens,
		hiddenRevokedCount,
		matchesQuery,
		matchesStatus,
		type TokenGrouping,
		type TokenStatusFilter
	} from '#lib/features/tokens/token-table.ts';
	import { createTableState } from '#lib/state/table.svelte.ts';
	import { can } from '#lib/permissions.ts';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import X from '@lucide/svelte/icons/x';
	import PageShell from '#lib/components/layout/page-shell.svelte';

	let { data, form } = $props();
	let createOpen = $state(false);
	// `recopyable` switches the dialog copy between "stored only as a hash, gone
	// forever" and "you can reveal this again later".
	let secret = $state<RevealedSecret | null>(null);
	let editing = $state<EditTokenValues | null>(null);
	// the project a ?project= link asked for; held here because the param itself
	// is dropped from the URL right away
	let preselectedProjectId = $state<string | null>(null);

	const canManage = $derived(can(data.actor, 'tokens:manage'));
	// the team column only earns its width when the org has more than one team
	const showTeam = $derived(data.teams.length > 1);
	// the scope switcher's project, as the create form's starting choice; a sandbox is its own choice
	const scopedProjectChoice = $derived.by(() => {
		const id = data.scope.projectId;
		if (!id) return undefined;
		return data.projects.find((p) => p.id === id)?.type === 'sandbox' ? SANDBOX_CHOICE : id;
	});
	const canManageProjects = $derived(can(data.actor, 'projects:manage'));
	// members with no team to file under still issue tokens, into their sandbox
	const canIssue = $derived(canManage || data.sandboxDays !== undefined);
	// the sandbox is a project of its own; the dialogs offer it as "My sandbox"
	const teamProjects = $derived(data.projects.filter((p) => p.type !== 'sandbox'));

	// One-shot params: consumed once, then removed so a reload doesn't replay
	// them. Deferred because replaceState throws until the router has started,
	// which is after the first effects run on a full page load.
	function dropSearchParam(key: string) {
		const { pathname, search } = withoutSearchParam(new URL(page.url.href), key);
		// page.url already carries the base path, so this is resolved as-is
		const href = `${pathname}${search}` as ResolvedPathname;
		setTimeout(() => goto(href, { shallow: true, replace: true, state: page.state }));
	}

	// ?issue=<id> (linked from a project page) opens the create dialog on that project.
	// Not `project`: that param is the scope switcher's and must stay in the URL.
	$effect(() => {
		const requested = page.url.searchParams.get('issue');
		if (!requested) return;
		untrack(() => {
			if (canIssue) {
				preselectedProjectId = requested;
				createOpen = true;
			}
			dropSearchParam('issue');
		});
	});

	// ?deleted=<name>: the token detail page redirects here after deleting
	$effect(() => {
		const deleted = page.url.searchParams.get('deleted');
		if (!deleted) return;
		untrack(() => {
			toast.success(`Token “${deleted}” deleted`);
			dropSearchParam('deleted');
		});
	});

	/** The action whose dialog is open shows its own errors inline. */
	function openDialogAction(): TokenAction | null {
		if (createOpen) return 'create';
		if (editing) return 'update';
		return null;
	}

	// Surface action results: a fresh secret from create is revealed once (and the
	// create dialog closes), a re-copy reveal shows the stored secret again, a
	// successful update closes the edit dialog, and everything else is a toast.
	$effect(() => {
		const result = form;
		untrack(() => {
			// a rotate error renders in the row's dialog, which is never tracked here
			const t = actionToast(
				result,
				openDialogAction() ?? (result?.action === 'rotate' ? 'rotate' : null)
			);
			if (t) toast[t.kind](t.message);
			if (result?.created) {
				secret = result.created;
				createOpen = false;
				preselectedProjectId = null;
			}
			if (result?.revealed) {
				secret = { ...result.revealed, recopyable: true };
			}
			// a rotation reveals the replacement in the same dialog a create does
			if (result?.rotated) {
				secret = result.rotated;
			}
			if (result?.action === 'update' && result.success) editing = null;
		});
	});

	const stats = $derived(tokenStats(data.tokens));

	let statusFilter = $state<TokenStatusFilter>('current');
	let projectFilter = $state('all');
	let grouping = $state<TokenGrouping>('none');

	const table = createTableState({
		rows: () => data.tokens,
		matches: matchesQuery,
		predicate: () => {
			const status = statusFilter;
			const project = projectFilter;
			return (t) => matchesStatus(t, status) && (project === 'all' || t.projectId === project);
		},
		sorters: TOKEN_SORTERS,
		initialSort: 'created',
		initialDir: 'desc',
		dirFor: (key) => (key === 'lastUsed' || key === 'created' ? 'desc' : 'asc')
	});
	const groups = $derived(groupTokens(table.visible, grouping));
	// the default "Not revoked" filter hides revoked rows; the count says so and offers a way back
	const revokedHidden = $derived(hiddenRevokedCount(data.tokens, statusFilter));

	const projectOptions = $derived([
		{ value: 'all', label: 'All projects' },
		...data.projects.map((s) => ({ value: s.id, label: s.name }))
	]);
	const labelOf = (options: { value: string; label: string }[], value: string) =>
		options.find((o) => o.value === value)?.label ?? '';
	// short forms for the 32px trigger, which carries a muted prefix
	const GROUP_SHORT: Record<TokenGrouping, string> = {
		none: 'None',
		project: 'Project',
		status: 'Status'
	};

	const projectShort = $derived(
		projectFilter === 'all' ? 'All' : labelOf(projectOptions, projectFilter)
	);
	const hasFilters = $derived(
		table.query.trim() !== '' || statusFilter !== 'current' || projectFilter !== 'all'
	);

	function clearFilters() {
		table.query = '';
		statusFilter = 'current';
		projectFilter = 'all';
	}

	const COLUMNS = [
		{ key: 'name', label: 'Name', class: '' },
		{ key: 'project', label: 'Scope', class: '' },
		{ key: null, label: 'Endpoints', class: '' },
		{ key: null, label: 'Expires', class: 'hidden md:table-cell' },
		{ key: 'lastUsed', label: 'Last used', class: '' },
		{ key: 'status', label: 'Status', class: '' }
	] as const;

	function startEdit(t: Token) {
		editing = {
			id: t.id,
			name: t.name,
			projectId: t.isSandbox && data.sandboxDays !== undefined ? SANDBOX_CHOICE : t.projectId,
			environmentId: t.environmentId,
			scopes: [...t.scopes],
			...inlineLimitsFromRow(t),
			expiresAt: t.expiresAt,
			recopyable: t.recopyable
		};
	}
</script>

<PageShell width="default">
	<PageHeader
		title="Tokens"
		description="Bearer tokens your projects use to authenticate to the gateway."
	>
		{#snippet meta()}
			{stats.total} tokens · {stats.active} active · {stats.inactive} expired/revoked
		{/snippet}
		{#snippet action()}
			{#if canIssue}
				<CreateTokenDialog
					bind:open={
						() => createOpen,
						(v) => {
							createOpen = v;
							if (!v) preselectedProjectId = null;
						}
					}
					projectId={preselectedProjectId ?? scopedProjectChoice}
					teamId={data.scope.teamId}
					environmentId={data.scope.environmentId}
					projects={teamProjects}
					teams={data.teams}
					sandboxDays={data.sandboxDays}
					teamToken={canManage}
					environments={data.environments}
					canCreateProject={canManageProjects}
					defaults={data.defaults}
					modelSuggestions={data.modelSuggestions}
					templates={data.templates}
					providers={data.providers}
					recopyDefault={data.recopyDefault}
					message={dialogMessage(form, 'create')}
				/>
			{/if}
		{/snippet}
	</PageHeader>

	{#if data.tokens.length === 0}
		<EmptyState
			icon={KeyRound}
			title="No tokens yet"
			description={canManage
				? 'Issue a token to start calling the gateway. New tokens land in the Default project — organise them into projects later.'
				: data.sandboxDays !== undefined
					? 'Issue a test token in your sandbox to try the gateway. Promote it into a project later.'
					: 'Only owners and admins can issue tokens here — ask one of them for a token.'}
		>
			{#if canIssue}
				<Button onclick={() => (createOpen = true)}>+ New token</Button>
			{/if}
		</EmptyState>
	{:else}
		<div class="flex flex-wrap items-center gap-2">
			<SearchInput
				bind:value={table.query}
				placeholder="Search name, project, model…"
				class="w-full sm:w-72 sm:shrink-0"
			/>
			<Select.Root type="single" bind:value={projectFilter}>
				<Select.Trigger size="sm" class="rounded-lg">
					<span class="text-muted-foreground">Project:</span>&nbsp;{projectShort}
				</Select.Trigger>
				<Select.Content>
					{#each projectOptions as o (o.value)}
						<Select.Item value={o.value} label={o.label}>{o.label}</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
			<Select.Root type="single" bind:value={statusFilter}>
				<Select.Trigger size="sm" class="rounded-lg">
					<span class="text-muted-foreground">Status:</span>&nbsp;{labelOf(
						STATUS_FILTER_OPTIONS,
						statusFilter
					)}
				</Select.Trigger>
				<Select.Content>
					{#each STATUS_FILTER_OPTIONS as o (o.value)}
						<Select.Item value={o.value} label={o.label}>{o.label}</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
			<Select.Root type="single" bind:value={grouping}>
				<Select.Trigger size="sm" class="rounded-lg">
					<span class="text-muted-foreground">Group:</span>&nbsp;{GROUP_SHORT[grouping]}
				</Select.Trigger>
				<Select.Content>
					{#each GROUPING_OPTIONS as o (o.value)}
						<Select.Item value={o.value} label={o.label}>{o.label}</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
			{#if hasFilters}
				<Button variant="ghost" size="sm" onclick={clearFilters} class="h-8">
					<X class="size-4" /> Clear
				</Button>
			{/if}
			<span
				class="ml-auto flex items-center gap-1.5 font-mono text-xs whitespace-nowrap text-muted-foreground tabular-nums"
			>
				<span>{table.visible.length} of {data.tokens.length}</span>
				{#if revokedHidden > 0}
					<span aria-hidden="true">·</span>
					<span>{revokedHidden} revoked hidden</span>
					<Button
						variant="link"
						size="sm"
						class="h-auto p-0 font-mono text-xs text-brand-ink"
						onclick={() => (statusFilter = 'all')}>Show all</Button
					>
				{/if}
			</span>
		</div>

		<div class="data-table">
			<div class="overflow-x-auto">
				<Table.Root>
					<Table.Header>
						<Table.Row class="hover:bg-transparent">
							{#each COLUMNS as c (c.label)}
								{#if c.key}
									{@const key = c.key}
									<SortableHeader
										label={c.label}
										active={table.sortKey === key}
										dir={table.sortDir}
										class="px-3 whitespace-nowrap {c.class}"
										onclick={() => table.toggleSort(key)}
									/>
								{:else}
									<Table.Head class={c.class}>{c.label}</Table.Head>
								{/if}
							{/each}
							<Table.Head class="w-10" />
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#if table.visible.length === 0}
							<Table.Row class="hover:bg-transparent">
								<Table.Cell
									colspan={COLUMNS.length + 1}
									class="py-8 text-center text-sm text-muted-foreground"
								>
									No tokens match these filters.
									<Button variant="link" size="sm" onclick={clearFilters}>Clear filters</Button>
								</Table.Cell>
							</Table.Row>
						{/if}
						{#each groups as g (g.key)}
							{#if grouping !== 'none'}
								<Table.Row class="bg-muted/40 hover:bg-muted/40">
									<Table.Cell colspan={COLUMNS.length + 1} class="py-2 text-xs font-medium">
										{#if g.projectId}
											<a
												href={resolve('/app/projects/[id]', { id: g.projectId })}
												class="hover:underline">{g.label}</a
											>
										{:else}
											<span class="capitalize">{g.label}</span>
										{/if}
										<span class="ml-1 text-muted-foreground tabular-nums">· {g.tokens.length}</span>
									</Table.Cell>
								</Table.Row>
							{/if}
							{#each g.tokens as t (t.id)}
								<TokenRow
									token={t}
									{canManage}
									onEdit={startEdit}
									series={data.requestDaily[t.id] ?? []}
									{showTeam}
									rotateMessage={dialogMessage(form, 'rotate')}
								/>
							{/each}
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
		</div>
	{/if}
</PageShell>

<!-- one-time secret reveal -->
<SecretDialog
	{secret}
	onClose={() => {
		secret = null;
		refreshAll();
	}}
/>

<EditTokenDialog
	{editing}
	onClose={() => (editing = null)}
	templates={data.templates}
	providers={data.providers}
	projects={teamProjects}
	teams={data.teams}
	environments={data.environments}
	canCreateProject={canManageProjects}
	defaults={data.defaults}
	modelSuggestions={data.modelSuggestions}
	sandboxDays={data.sandboxDays}
	message={dialogMessage(form, 'update')}
/>
