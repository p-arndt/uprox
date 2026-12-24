<script lang="ts">
	import DataTable from '#lib/components/data/data-table.svelte';
	import type { Column } from '#lib/components/data/data-table.ts';
	import Money from '#lib/components/data/money.svelte';
	import RelativeTime from '#lib/components/data/relative-time.svelte';
	import RowMenu from '#lib/components/data/row-menu.svelte';
	import StatusMark from '#lib/components/data/status-mark.svelte';
	import UsageBar from '#lib/components/data/usage-bar.svelte';
	import ConfirmDialog from '#lib/components/form/confirm-dialog.svelte';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { formatCount } from '#lib/format.ts';
	import { createTableState } from '#lib/state/table.svelte.ts';
	import { TOKENS, type SampleToken } from './sample';

	let { rows = TOKENS, loading = false }: { rows?: SampleToken[]; loading?: boolean } = $props();

	const table = createTableState({
		rows: () => rows,
		initialSort: 'spend',
		initialDir: 'desc',
		sorters: {
			name: (a, b) => a.name.localeCompare(b.name),
			requests: (a, b) => a.requests - b.requests,
			spend: (a, b) => a.spend - b.spend
		}
	});

	let deleting = $state<SampleToken | null>(null);

	const columns: Column<SampleToken>[] = $derived([
		{ key: 'name', label: 'Token', cell: name, sortable: true },
		{ key: 'status', label: 'Status', cell: status },
		{ key: 'used', label: 'Last used', cell: used },
		{
			key: 'requests',
			label: 'Requests',
			numeric: true,
			sortable: true,
			text: (t) => formatCount(t.requests)
		},
		{ key: 'spend', label: 'Spend', numeric: true, sortable: true, cell: spend },
		{
			key: 'budget',
			label: 'Monthly budget',
			cell: budget,
			class: 'w-48 rows:w-auto rows:col-span-2'
		}
	]);
</script>

{#snippet name(t: SampleToken)}
	<span class="font-medium break-words">{t.name}</span>
	<code class="block text-xs text-muted-foreground">{t.prefix}…</code>
{/snippet}
{#snippet status(t: SampleToken)}<StatusMark status={t.status} label={t.statusLabel} />{/snippet}
{#snippet used(t: SampleToken)}<RelativeTime value={t.lastUsed} />{/snippet}
{#snippet spend(t: SampleToken)}<Money value={t.spend} digits={2} />{/snippet}
{#snippet budget(t: SampleToken)}
	<UsageBar label="Monthly budget of {t.name}" used={t.spend} limit={t.limit} compact />
{/snippet}

<DataTable
	caption="Tokens"
	{columns}
	rows={table.visible}
	rowKey={(t) => t.id}
	rowHref={(t) => `#${t.prefix}`}
	sort={{ key: table.sortKey, dir: table.sortDir }}
	onSort={(key) => table.toggleSort(key)}
	{loading}
	collapse="lg"
	tall
>
	{#snippet actions(t)}
		<RowMenu
			name={t.name}
			actions={[
				{ label: 'Edit limits', onSelect: () => {} },
				{ label: 'Rotate token', onSelect: () => {} },
				{ label: 'Delete token', destructive: true, onSelect: () => (deleting = t) }
			]}
		/>
	{/snippet}
	{#snippet empty()}
		<EmptyState
			title="No tokens yet"
			description="A token lets an application call every model you allow. It needs a name and nothing else."
		>
			<Button>New token</Button>
		</EmptyState>
	{/snippet}
</DataTable>

<ConfirmDialog
	bind:open={() => deleting !== null, (open) => !open && (deleting = null)}
	title="Delete token {deleting?.name}?"
	description="Applications that use it get a 401 at once. This cannot be undone."
	actionLabel="Delete token"
	action="?/delete"
	confirmName={deleting?.name}
/>
