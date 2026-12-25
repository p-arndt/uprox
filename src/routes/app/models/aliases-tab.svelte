<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { RowAction } from '#lib/components/data/row-menu.svelte';
	import ConfirmDialog from '#lib/components/form/confirm-dialog.svelte';
	import EntityDialog from '#lib/components/form/entity-dialog.svelte';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import AliasForm from '#lib/features/aliases/alias-form.svelte';
	import AliasTable from '#lib/features/aliases/alias-table.svelte';
	import { isServed } from '#lib/features/aliases/alias-targets.ts';
	import { effectivePermissions } from '#lib/permissions.ts';
	import { requestFilterParams } from '#lib/request-view.ts';
	import type { PageData } from './$types';
	import { m } from '#lib/paraglide/messages.js';

	let {
		data,
		canConnect,
		set
	}: {
		data: PageData;
		canConnect: boolean;
		set: (changes: Record<string, string | null>) => unknown;
	} = $props();

	type Alias = PageData['aliases'][number];

	const params = $derived(page.url.searchParams);
	const editing = $derived(data.aliases.find((a) => a.name === params.get('alias')) ?? null);
	const open = $derived(canConnect && (params.has('new') || editing !== null));
	// Kept while the dialog fades out.
	let shown = $state<Alias | null>(null);
	$effect.pre(() => {
		if (open) shown = editing;
	});
	let deleting = $state<Alias | null>(null);
	let confirming = $state(false);

	const context = $derived({
		connections: data.connections,
		listed: data.listed,
		aliases: data.aliases.map((a) => a.name)
	});
	const readsRequests = $derived(
		data.bindings.some((b) =>
			effectivePermissions(b.permissions, b.scope).includes('requests.read')
		)
	);

	const close = () => set({ new: null, alias: null });

	function actionsFor(alias: Alias): RowAction[] {
		const actions: RowAction[] = [];
		if (canConnect) {
			actions.push({
				label: m.connections_action_edit(),
				onSelect: () => set({ alias: alias.name })
			});
		}
		if (readsRequests) {
			actions.push({
				label: m.nav_requests(),
				href: `${resolve('/app/requests')}?${requestFilterParams({ q: alias.name })}`
			});
		}
		if (canConnect) {
			actions.push({
				label: m.connections_action_delete(),
				destructive: true,
				onSelect: () => {
					deleting = alias;
					confirming = true;
				}
			});
		}
		return actions;
	}
</script>

<AliasTable aliases={data.aliases} {actionsFor}>
	{#snippet empty()}
		<EmptyState title={m.aliases_none()} description={m.aliases_none_description()}>
			{#if canConnect}<Button onclick={() => set({ new: '1' })}>{m.models_new_alias()}</Button>{/if}
		</EmptyState>
	{/snippet}
</AliasTable>

<EntityDialog
	{open}
	onClose={close}
	title={shown ? m.aliases_edit_title({ name: shown.name }) : m.models_new_alias()}
	class="sm:max-w-lg"
>
	{#key shown?.id}
		<AliasForm
			alias={shown}
			{context}
			known={data.rows.map((row) => row.model)}
			oncancel={close}
			onsaved={async () => {
				await close();
				await refreshAll();
			}}
		/>
	{/key}
</EntityDialog>

<ConfirmDialog
	bind:open={confirming}
	title={m.aliases_delete_title({ name: deleting?.name ?? '' })}
	description={deleting && isServed(deleting.name, context)
		? m.aliases_delete_kept({ name: deleting.name })
		: m.aliases_delete_gone({ name: deleting?.name ?? '' })}
	actionLabel={m.aliases_delete_action()}
	action="?/deleteAlias"
	confirmName={deleting?.name}
>
	{#snippet fields()}<input type="hidden" name="id" value={deleting?.id ?? ''} />{/snippet}
</ConfirmDialog>
