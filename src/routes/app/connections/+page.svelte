<script lang="ts">
	import { SvelteMap } from 'svelte/reactivity';
	import { goto, refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import type { RowAction } from '#lib/components/data/row-menu.svelte';
	import ConfirmDialog from '#lib/components/form/confirm-dialog.svelte';
	import EntityDialog from '#lib/components/form/entity-dialog.svelte';
	import Notice from '#lib/components/layout/notice.svelte';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import Section from '#lib/components/layout/section.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import ConnectDialog from '#lib/features/connections/connect-dialog.svelte';
	import ConnectionTable, {
		type ConnectionRow
	} from '#lib/features/connections/connection-table.svelte';
	import { type ConnectedResult, type TestOutcome } from '#lib/features/connections/connections.ts';
	import EditForm from '#lib/features/connections/edit-form.svelte';
	import ProviderList from '#lib/features/connections/provider-list.svelte';
	import ReplaceKeyDialog from '#lib/features/connections/replace-key-dialog.svelte';
	import { testConnection } from '#lib/features/connections/test-connection.ts';
	import { requestFilterParams } from '#lib/request-view.ts';
	import { m } from '#lib/paraglide/messages.js';

	let { data } = $props();

	type RowDialog = 'edit' | 'key' | 'delete';

	const tests = new SvelteMap<string, TestOutcome | 'running'>();
	let connecting = $state(false);
	let provider = $state<string | null>(null);
	let dialog = $state<RowDialog | null>(null);
	// Kept after closing: the dialog still shows its text while it fades out.
	let selected = $state<ConnectionRow | null>(null);
	let announcement = $state('');

	const isNew = $derived(page.url.searchParams.has('new'));
	const selectedProvider = $derived(data.providers.find((p) => p.id === selected?.provider));
	const aliasHref = (name: string) =>
		`${resolve('/app/models')}?${new URLSearchParams({ tab: 'aliases', alias: name })}`;
	const aliasBlock = $derived(m.connections_alias_uses({ alias: selected?.alias ?? '' }));
	const close = () => (dialog = null);

	function connect(id: string | null) {
		provider = id;
		connecting = true;
	}

	function setConnecting(open: boolean) {
		connecting = open;
		// a reload must not open the dialog again
		if (!open && isNew) goto(resolve('/app/connections'), { replace: true, reset: false });
	}

	async function test(connection: Pick<ConnectionRow, 'id' | 'label'>) {
		if (tests.get(connection.id) === 'running') return;
		tests.set(connection.id, 'running');
		announcement = '';
		const outcome = await testConnection(connection.id);
		tests.set(connection.id, outcome);
		announcement =
			outcome.status === 'ok'
				? m.connections_announce_ok({ label: connection.label })
				: outcome.status === 'failed'
					? m.connections_announce_failed({ label: connection.label, message: outcome.message })
					: m.connections_announce_untested({ label: connection.label, reason: outcome.reason });
	}

	function onconnected(connection: ConnectedResult) {
		if (connection.tested) tests.set(connection.id, { status: 'ok', models: connection.models });
	}

	async function onedited(connection: ConnectionRow, moved: boolean) {
		close();
		await refreshAll();
		if (moved) await test(connection);
	}

	function actionsFor(connection: ConnectionRow): RowAction[] {
		const open = (next: RowDialog) => () => {
			selected = connection;
			dialog = next;
		};
		return [
			{ label: m.connections_action_test(), onSelect: () => void test(connection) },
			{ label: m.connections_action_edit(), onSelect: open('edit') },
			{ label: m.connections_action_replace_key(), onSelect: open('key') },
			{
				label: m.nav_requests(),
				href: `${resolve('/app/requests')}?${requestFilterParams({ connectionId: connection.id })}`
			},
			{ label: m.connections_action_delete(), destructive: true, onSelect: open('delete') }
		];
	}
</script>

<svelte:head><title>{m.connections_page_title()}</title></svelte:head>

<PageShell>
	<PageHeader title={m.nav_connections()}>
		{#snippet action()}
			{#if data.connections.length}
				<Button onclick={() => connect(null)}>{m.nav_connect_provider()}</Button>
			{/if}
		{/snippet}
	</PageHeader>

	{#if data.connections.length === 0}
		<Section title={m.connections_first_title()} description={m.connections_first_description()}>
			<div class="max-w-xl"><ProviderList providers={data.providers} onselect={connect} /></div>
		</Section>
	{:else}
		<div class="grid gap-4">
			<p class="max-w-[72ch] text-muted-foreground">
				{m.connections_priority_hint()}
			</p>
			{#if data.modelsUnavailable}
				<Notice title={m.connections_models_unavailable()}>
					{data.modelsUnavailable}
					{#snippet action()}
						<Button
							variant="outline"
							size="sm"
							class="border-edge"
							onclick={() => void refreshAll()}
						>
							{m.connections_try_again()}
						</Button>
					{/snippet}
				</Notice>
			{/if}
			<ConnectionTable
				connections={data.connections}
				providers={data.providers}
				{tests}
				{actionsFor}
			/>
		</div>
	{/if}
</PageShell>

<p class="sr-only" role="status">{announcement}</p>

<ConnectDialog
	bind:open={() => connecting || isNew, setConnecting}
	bind:provider
	providers={data.providers}
	existing={data.connections}
	{onconnected}
/>

<EntityDialog
	open={dialog === 'edit'}
	onClose={close}
	title={m.connections_edit_title({ label: selected?.label ?? '' })}
	class="sm:max-w-lg"
>
	{const connection = $derived(selected)}
	{#if connection && selectedProvider}
		<EditForm
			{connection}
			provider={selectedProvider}
			{aliasHref}
			oncancel={close}
			onsaved={(moved) => void onedited(connection, moved)}
		/>
	{/if}
</EntityDialog>

<ReplaceKeyDialog
	open={dialog === 'key'}
	connection={selected}
	provider={selectedProvider}
	onclose={() => {
		close();
		void refreshAll();
	}}
	onreplaced={(id, outcome) => tests.set(id, outcome)}
/>

<EntityDialog
	open={dialog === 'delete' && Boolean(selected?.alias)}
	onClose={close}
	title={m.connections_cannot_delete({ label: selected?.label ?? '' })}
	description={aliasBlock}
>
	<div class="flex flex-wrap justify-end gap-2">
		<Button variant="outline" onclick={close}>{m.connections_close()}</Button>
		<Button href={aliasHref(selected?.alias ?? '')}>{m.connections_show_alias()}</Button>
	</div>
</EntityDialog>

<ConfirmDialog
	bind:open={() => dialog === 'delete' && !selected?.alias, (open) => !open && close()}
	title={m.connections_delete_title({ label: selected?.label ?? '' })}
	description={m.connections_delete_description()}
	actionLabel={m.connections_delete_action()}
	action="?/delete"
	confirmName={selected?.label}
	onDone={() => toast(m.connections_deleted_toast())}
>
	{#snippet fields()}<input type="hidden" name="id" value={selected?.id ?? ''} />{/snippet}
</ConfirmDialog>
