<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import EntityDialog from '#lib/components/form/entity-dialog.svelte';
	import FormError from '#lib/components/form/form-error.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import ConnectForm from './connect-form.svelte';
	import type {
		ConnectedResult,
		ExistingConnection,
		ProviderInfo,
		TestOutcome
	} from './connections';
	import { focusOnMount } from './focus';
	import { m } from '#lib/paraglide/messages.js';
	import { actionProblem, postAction } from './post-action';
	import ProviderList from './provider-list.svelte';
	import ReplaceKeyForm from './replace-key-form.svelte';
	import { testConnection } from './test-connection';
	import TestResult from './test-result.svelte';

	let {
		open = $bindable(false),
		provider = $bindable(null),
		providers,
		existing,
		onconnected
	}: {
		open?: boolean;
		/** id of a provider chosen before the dialog opened; null starts with the list */
		provider?: string | null;
		providers: readonly ProviderInfo[];
		existing: readonly ExistingConnection[];
		/** called once per kept connection, after the dialog closed and the page data reloaded */
		onconnected?: (connection: ConnectedResult) => void;
	} = $props();

	let saved = $state<{ id: string; slug: string; label: string } | null>(null);
	let outcome = $state<TestOutcome | null>(null);
	let replacing = $state(false);
	let deleting = $state(false);
	let deleteError = $state<string | null>(null);

	const chosen = $derived(providers.find((p) => p.id === provider));
	const title = $derived(
		!chosen
			? m.connections_connect_provider()
			: replacing && saved
				? m.connections_replace_key_of({ label: saved.label })
				: m.connections_connect_named({ provider: chosen.label })
	);

	function reset() {
		open = false;
		provider = null;
		saved = null;
		outcome = null;
		replacing = false;
		deleteError = null;
	}

	async function onsaved(connection: { id: string; slug: string; label: string }) {
		saved = connection;
		const result = await testConnection(connection.id);
		// closed in the meantime
		if (saved?.id === connection.id) outcome = result;
	}

	/** Closing keeps what was saved, whichever way the dialog is closed. */
	async function close() {
		if (deleting) return;
		const kept = saved;
		const result = outcome;
		reset();
		if (!kept) return;
		await refreshAll();
		onconnected?.({
			...kept,
			tested: result?.status === 'ok',
			models: result?.status === 'ok' ? result.models : null
		});
	}

	async function discard() {
		if (!saved || deleting) return;
		deleting = true;
		deleteError = null;
		const result = await postAction(`${resolve('/app/connections')}?/delete`, { id: saved.id });
		deleting = false;
		if (result.type !== 'success') {
			deleteError = actionProblem(result).message;
			return;
		}
		reset();
		await refreshAll();
	}
</script>

<EntityDialog {open} onClose={close} {title} class="sm:max-w-lg">
	{#if !chosen}
		<ProviderList {providers} onselect={(id) => (provider = id)} />
	{:else if saved && replacing}
		<ReplaceKeyForm
			id={saved.id}
			provider={chosen}
			oncancel={() => (replacing = false)}
			onreplaced={(result) => {
				outcome = result;
				replacing = false;
			}}
		/>
	{:else if saved && outcome}
		<TestResult label={saved.label} {outcome} />
		<FormError message={deleteError} />
		<div class="flex flex-wrap justify-end gap-2">
			{#if outcome.status === 'failed'}
				<Button
					variant="ghost"
					class="mr-auto text-alarm hover:text-alarm"
					aria-disabled={deleting}
					onclick={discard}
				>
					{m.connections_delete()}
				</Button>
				<Button variant="outline" onclick={close}>{m.connections_keep_anyway()}</Button>
				<Button onclick={() => (replacing = true)} {@attach focusOnMount}>
					{m.connections_replace_key()}
				</Button>
			{:else}
				<Button onclick={close} {@attach focusOnMount}>{m.connections_done()}</Button>
			{/if}
		</div>
	{:else}
		{#key chosen.id}
			<ConnectForm
				provider={chosen}
				{existing}
				testing={saved !== null}
				{onsaved}
				onback={() => (provider = null)}
			/>
		{/key}
	{/if}
</EntityDialog>
