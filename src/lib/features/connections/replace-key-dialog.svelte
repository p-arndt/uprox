<script lang="ts">
	import EntityDialog from '#lib/components/form/entity-dialog.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { ProviderInfo, TestOutcome } from './connections';
	import { m } from '#lib/paraglide/messages.js';
	import { focusOnMount } from './focus';
	import ReplaceKeyForm from './replace-key-form.svelte';
	import TestResult from './test-result.svelte';

	let {
		open,
		connection,
		provider,
		onreplaced,
		onclose
	}: {
		open: boolean;
		connection: { id: string; label: string } | null;
		provider: ProviderInfo | undefined;
		onreplaced: (id: string, outcome: TestOutcome) => void;
		onclose: () => void;
	} = $props();

	let outcome = $state<TestOutcome | null>(null);
	let retry = $state(0);

	function close() {
		outcome = null;
		onclose();
	}
</script>

<EntityDialog
	{open}
	onClose={close}
	title={m.connections_replace_key_of({ label: connection?.label ?? '' })}
>
	{#if connection && provider}
		{#if outcome}
			<TestResult label={connection.label} {outcome} />
			<div class="flex flex-wrap justify-end gap-2">
				{#if outcome.status === 'failed'}
					<Button variant="outline" onclick={close}>{m.connections_keep_anyway()}</Button>
					<Button
						onclick={() => {
							outcome = null;
							retry += 1;
						}}
						{@attach focusOnMount}
					>
						{m.connections_replace_key()}
					</Button>
				{:else}
					<Button onclick={close} {@attach focusOnMount}>{m.connections_done()}</Button>
				{/if}
			</div>
		{:else}
			{#key retry}
				<ReplaceKeyForm
					id={connection.id}
					{provider}
					oncancel={close}
					onreplaced={(result) => {
						if (!connection) return;
						outcome = result;
						onreplaced(connection.id, result);
					}}
				/>
			{/key}
		{/if}
	{/if}
</EntityDialog>
