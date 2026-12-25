<script lang="ts">
	import PersonMark from '#lib/components/brand/person-mark.svelte';
	import type { Column } from '#lib/components/data/data-table.ts';
	import DataTable from '#lib/components/data/data-table.svelte';
	import RelativeTime from '#lib/components/data/relative-time.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { AuditItem } from './audit-page.server';

	let { items, loading }: { items: AuditItem[]; loading: boolean } = $props();

	// Stacked, the sentence leads and needs no caption; the time goes below it.
	const columns: Column<AuditItem>[] = [
		{
			key: 'time',
			label: m.audit_column_time(),
			cell: time,
			class: 'w-28 rows:w-auto rows:order-1'
		},
		{ key: 'who', label: m.audit_column_who(), cell: who, class: 'w-64 rows:w-auto rows:order-3' },
		{
			key: 'what',
			label: m.audit_column_what(),
			cell: what,
			class: 'w-[28%] rows:w-auto rows:order-first rows:col-span-2 rows:before:hidden!'
		},
		{ key: 'details', label: m.audit_column_details(), cell: details, class: 'rows:order-2' },
		{ key: 'ip', label: m.audit_column_ip(), cell: ip, class: 'w-36 rows:hidden' }
	];
</script>

{#snippet time(row: AuditItem)}
	<span class="text-muted-foreground"><RelativeTime value={row.createdAt} /></span>
{/snippet}
{#snippet who(row: AuditItem)}
	<span class="flex min-w-0 items-center gap-2.5">
		<PersonMark name={row.actor ?? 'uprox'} class="size-7 text-xs" />
		<span class="wrap-anywhere">{row.actor ?? 'uprox'}</span>
	</span>
{/snippet}
{#snippet what({ what, href }: AuditItem)}
	{what.before}
	{#if what.name && href}
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- built on the server from a fixed list -->
		<a {href} class="font-medium break-words underline-offset-4 hover:underline">{what.name}</a>
	{:else if what.name}
		<span class="font-medium break-words">{what.name}</span>
	{/if}
	{what.after}
{/snippet}
{#snippet details(row: AuditItem)}
	{#if row.details}
		<span class="break-words">{row.details}</span>
	{:else}
		<span class="text-muted-foreground" aria-hidden="true">—</span><span class="sr-only">
			{m.audit_details_none()}
		</span>
	{/if}
{/snippet}
{#snippet ip(row: AuditItem)}
	<span class="wrap-anywhere tabular-nums">{row.ip ?? '—'}</span>
{/snippet}

<DataTable
	caption={m.audit_table_caption()}
	{columns}
	rows={items}
	rowKey={(r) => r.id}
	{loading}
	tall
/>
