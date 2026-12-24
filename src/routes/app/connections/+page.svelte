<script lang="ts">
	import { SvelteMap } from 'svelte/reactivity';
	import { goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import type { RowAction } from '$lib/components/data/row-menu.svelte';
	import ConfirmDialog from '$lib/components/form/confirm-dialog.svelte';
	import EntityDialog from '$lib/components/form/entity-dialog.svelte';
	import Notice from '$lib/components/layout/notice.svelte';
	import PageHeader from '$lib/components/layout/page-header.svelte';
	import PageShell from '$lib/components/layout/page-shell.svelte';
	import Section from '$lib/components/layout/section.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import ConnectDialog from '$lib/features/connections/connect-dialog.svelte';
	import ConnectionTable, {
		type ConnectionRow
	} from '$lib/features/connections/connection-table.svelte';
	import { type ConnectedResult, type TestOutcome } from '$lib/features/connections/connections';
	import EditForm from '$lib/features/connections/edit-form.svelte';
	import ProviderList from '$lib/features/connections/provider-list.svelte';
	import ReplaceKeyDialog from '$lib/features/connections/replace-key-dialog.svelte';
	import { testConnection } from '$lib/features/connections/test-connection';
	import { requestFilterParams } from '$lib/request-view';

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
	const aliasBlock = $derived(`The alias "${selected?.alias ?? ''}" uses this connection.`);
	const close = () => (dialog = null);

	function connect(id: string | null) {
		provider = id;
		connecting = true;
	}

	function setConnecting(open: boolean) {
		connecting = open;
		// a reload must not open the dialog again
		if (!open && isNew) goto(resolve('/app/connections'), { replaceState: true, noScroll: true });
	}

	async function test(connection: Pick<ConnectionRow, 'id' | 'label'>) {
		if (tests.get(connection.id) === 'running') return;
		tests.set(connection.id, 'running');
		announcement = '';
		const outcome = await testConnection(connection.id);
		tests.set(connection.id, outcome);
		announcement =
			outcome.status === 'ok'
				? `${connection.label} works`
				: outcome.status === 'failed'
					? `${connection.label} failed: ${outcome.message}`
					: `${connection.label} was not tested: ${outcome.reason}`;
	}

	function onconnected(connection: ConnectedResult) {
		if (connection.tested) tests.set(connection.id, { status: 'ok', models: connection.models });
	}

	async function onedited(connection: ConnectionRow, moved: boolean) {
		close();
		await invalidateAll();
		if (moved) await test(connection);
	}

	function actionsFor(connection: ConnectionRow): RowAction[] {
		const open = (next: RowDialog) => () => {
			selected = connection;
			dialog = next;
		};
		return [
			{ label: 'Test', onSelect: () => void test(connection) },
			{ label: 'Edit…', onSelect: open('edit') },
			{ label: 'Replace key…', onSelect: open('key') },
			{
				label: 'Requests',
				href: `${resolve('/app/requests')}?${requestFilterParams({ connectionId: connection.id })}`
			},
			{ label: 'Delete…', destructive: true, onSelect: open('delete') }
		];
	}
</script>

<svelte:head><title>Connections · uprox</title></svelte:head>

<PageShell>
	<PageHeader title="Connections">
		{#snippet action()}
			{#if data.connections.length}
				<Button onclick={() => connect(null)}>Connect a provider</Button>
			{/if}
		{/snippet}
	</PageHeader>

	{#if data.connections.length === 0}
		<Section
			title="Connect your first provider"
			description="uprox forwards requests with your provider key."
		>
			<div class="max-w-xl"><ProviderList providers={data.providers} onselect={connect} /></div>
		</Section>
	{:else}
		<div class="grid gap-4">
			<p class="max-w-[72ch] text-muted-foreground">
				When several connections serve a model, the highest priority is used.
			</p>
			{#if data.modelsUnavailable}
				<Notice title="The gateway is not answering, so the number of models can't be shown.">
					{data.modelsUnavailable}
					{#snippet action()}
						<Button
							variant="outline"
							size="sm"
							class="border-edge"
							onclick={() => void invalidateAll()}
						>
							Try again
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
	title="Edit {selected?.label ?? ''}"
	class="sm:max-w-lg"
>
	{@const connection = selected}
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
		void invalidateAll();
	}}
	onreplaced={(id, outcome) => tests.set(id, outcome)}
/>

<EntityDialog
	open={dialog === 'delete' && Boolean(selected?.alias)}
	onClose={close}
	title="{selected?.label ?? ''} can't be deleted"
	description={aliasBlock}
>
	<div class="flex flex-wrap justify-end gap-2">
		<Button variant="outline" onclick={close}>Close</Button>
		<Button href={aliasHref(selected?.alias ?? '')}>Show alias</Button>
	</div>
</EntityDialog>

<ConfirmDialog
	bind:open={() => dialog === 'delete' && !selected?.alias, (open) => !open && close()}
	title="Delete {selected?.label ?? ''}?"
	description="Models that only this connection serves stop working. It is also removed from every allowed list; a list that becomes empty refuses all requests."
	actionLabel="Delete connection"
	action="?/delete"
	confirmName={selected?.label}
	onDone={() => toast('Connection deleted')}
>
	{#snippet fields()}<input type="hidden" name="id" value={selected?.id ?? ''} />{/snippet}
</ConfirmDialog>
