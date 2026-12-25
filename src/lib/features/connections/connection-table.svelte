<script lang="ts" module>
	export interface ConnectionRow {
		id: string;
		label: string;
		slug: string;
		provider: string;
		baseUrl: string | null;
		keyHint: string | null;
		priority: number;
		nativeResponses: boolean;
		/** null while the gateway has no list */
		models: number | null;
		/** an alias that names this connection */
		alias: string | null;
	}
</script>

<script lang="ts">
	import ModelMark from '#lib/components/brand/model-mark.svelte';
	import Count from '#lib/components/data/count.svelte';
	import DataTable from '#lib/components/data/data-table.svelte';
	import type { Column } from '#lib/components/data/data-table.ts';
	import RowMenu, { type RowAction } from '#lib/components/data/row-menu.svelte';
	import StatusMark from '#lib/components/data/status-mark.svelte';
	import { addressHost, type ProviderInfo, type TestOutcome } from './connections';
	import { m } from '#lib/paraglide/messages.js';

	let {
		connections,
		providers,
		tests,
		actionsFor
	}: {
		/** in the order the gateway uses */
		connections: ConnectionRow[];
		providers: readonly ProviderInfo[];
		/** results of this visit by connection id */
		tests: ReadonlyMap<string, TestOutcome | 'running'>;
		actionsFor: (connection: ConnectionRow) => RowAction[];
	} = $props();

	const providerOf = (c: ConnectionRow) => providers.find((p) => p.id === c.provider);

	// Without a hint it is unknown whether an optional credential exists.
	const keyText = (c: ConnectionRow) =>
		c.keyHint
			? `…${c.keyHint}`
			: providerOf(c)?.optionalAuth
				? m.connections_key_not_shown()
				: m.connections_key_stored();

	const columns: Column<ConnectionRow>[] = $derived([
		{ key: 'label', label: m.connections_col_label(), cell: name },
		{
			key: 'provider',
			label: m.connections_col_provider(),
			text: (c) => providerOf(c)?.label ?? c.provider,
			class: 'rows:hidden'
		},
		{ key: 'address', label: m.connections_col_address(), cell: address },
		{ key: 'key', label: m.connections_col_key(), cell: key },
		{ key: 'models', label: m.connections_col_models(), numeric: true, cell: models },
		{
			key: 'priority',
			label: m.connections_col_priority(),
			numeric: true,
			text: (c) => c.priority
		},
		{
			key: 'test',
			label: m.connections_col_last_test(),
			cell: test,
			class: 'w-52 rows:w-auto rows:col-span-2'
		}
	]);
</script>

{#snippet name(c: ConnectionRow)}
	<span class="flex min-w-0 items-center gap-2.5">
		<ModelMark model={c.provider} class="size-7" />
		<span class="min-w-0">
			<span class="block font-medium break-words">{c.label}</span>
			<span class="block font-mono text-xs break-all text-muted-foreground">{c.slug}</span>
		</span>
	</span>
{/snippet}
{#snippet address(c: ConnectionRow)}
	{#if c.baseUrl}
		<span class="break-all" title={c.baseUrl}>{addressHost(c.baseUrl)}</span>
	{:else}
		<span class="text-muted-foreground">{m.connections_address_default()}</span>
	{/if}
{/snippet}
{#snippet key(c: ConnectionRow)}
	<span class={c.keyHint ? 'font-mono' : 'text-muted-foreground'}>{keyText(c)}</span>
{/snippet}
{#snippet models(c: ConnectionRow)}<Count value={c.models} />{/snippet}
{#snippet test(c: ConnectionRow)}
	{const result = $derived(tests.get(c.id))}
	{#if !result}
		<span class="text-muted-foreground">{m.connections_not_tested_yet()}</span>
	{:else if result === 'running'}
		<StatusMark status="pending" label={m.connections_testing()} />
	{:else if result.status === 'ok'}
		<StatusMark
			status="normal"
			label={result.models === null
				? m.connections_ok()
				: m.connections_ok_with_models({
						count: result.models,
						shown: result.models.toLocaleString('en-US')
					})}
		/>
	{:else if result.status === 'failed'}
		<StatusMark status="alarm" label={m.connections_failed_with({ message: result.message })} />
	{:else}
		<StatusMark status="off" label={m.connections_not_tested_reason({ reason: result.reason })} />
	{/if}
{/snippet}

<DataTable
	caption={m.connections_table_caption()}
	{columns}
	rows={connections}
	rowKey={(c) => c.id}
	tall
>
	{#snippet actions(c)}<RowMenu name={c.label} actions={actionsFor(c)} />{/snippet}
</DataTable>
