<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { Column } from '#lib/components/data/data-table.ts';
	import DataTable from '#lib/components/data/data-table.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { can, ORGANIZATION, type Scope } from '#lib/permissions.ts';
	import type { EffectiveLimits, GatewayResult, LimitSource } from '#lib/server/gateway-client.ts';
	import {
		effectiveRows,
		levelName,
		type ConnectionName,
		type EffectiveKind,
		type EffectiveRow
	} from './limit-text';

	// The table only; the page puts it in a Section titled "In effect".
	let {
		result,
		connections,
		only,
		subject = 'token',
		scope
	}: {
		result: GatewayResult<EffectiveLimits>;
		connections: ConnectionName[];
		/** one kind of rule, for the request that broke it */
		only?: EffectiveKind;
		/** what the limits belong to */
		subject?: 'token' | 'project';
		/** the project's scope; without it, people with rights on one team get fewer links */
		scope?: Extract<Scope, { type: 'project' }>;
	} = $props();

	let retrying = $state(false);
	const bindings = $derived(page.data.bindings ?? []);
	const showTeams = $derived(page.data.showTeams !== false);
	const rows = $derived(
		result.status === 'ok' ? effectiveRows(result.data, connections, only) : []
	);

	function hrefOf(source: LimitSource): string | null {
		const { scope: level, id } = source;
		const inProject: Scope = {
			type: 'project',
			projectId: level === 'project' ? id : (scope?.projectId ?? ''),
			teamId: scope?.teamId ?? ''
		};
		const target: Scope =
			level === 'organization'
				? ORGANIZATION
				: level === 'team'
					? { type: 'team', teamId: id }
					: inProject;
		if (!can(bindings, 'limits.write', target)) return null;
		switch (level) {
			case 'organization':
				return resolve('/app/settings');
			case 'team':
				return `${resolve('/app/teams/[id]', { id })}?tab=limits`;
			case 'project':
				return `${resolve('/app/projects/[id]', { id })}?tab=limits`;
			default:
				return `${resolve('/app/tokens/[id]', { id })}?tab=limits`;
		}
	}

	async function retry() {
		retrying = true;
		await refreshAll();
		retrying = false;
	}

	const columns: Column<EffectiveRow>[] = $derived([
		{ key: 'limit', label: m.limits_column_limit(), cell: limit, class: 'sm:w-52' },
		{ key: 'value', label: m.limits_column_value(), cell: value },
		{ key: 'source', label: m.limits_column_set_by(), cell: source, class: 'sm:w-52' }
	]);
</script>

{#snippet limit(row: EffectiveRow)}<span class="font-medium">{row.limit}</span>{/snippet}
{#snippet value(row: EffectiveRow)}
	<span
		class="break-words tabular-nums {row.blocks
			? 'text-alarm'
			: row.source
				? ''
				: 'text-muted-foreground'}"
	>
		{row.value}
	</span>
{/snippet}
{#snippet source(row: EffectiveRow)}
	{#if row.source}
		{const href = $derived(hrefOf(row.source))}
		{const name = $derived(levelName(row.source.scope, row.source.name, showTeams))}
		{#if href}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in hrefOf -->
			<a {href} class="text-primary underline-offset-2 hover:underline">{name}</a>
		{:else}
			{name}
		{/if}
	{:else}
		<span class="text-muted-foreground" aria-hidden="true">—</span>
		<span class="sr-only">{m.limits_source_none()}</span>
	{/if}
{/snippet}

{#snippet problem(text: string, reason?: string)}
	<div role="status">
		<p class="max-w-[68ch]">{text}</p>
		{#if reason}<p class="mt-1 text-muted-foreground">{reason}.</p>{/if}
		<Button
			variant="outline"
			size="sm"
			class="mt-3 border-edge"
			aria-disabled={retrying}
			onclick={() => !retrying && retry()}
		>
			{retrying ? m.limits_trying() : m.limits_try_again()}
		</Button>
	</div>
{/snippet}

{#if result.status === 'unavailable'}
	{@render problem(
		m.limits_gateway_down(),
		can(bindings, 'connections.write') ? result.reason : undefined
	)}
{:else if result.status === 'not_found'}
	{@render problem(
		subject === 'token'
			? m.limits_gateway_not_loaded_token()
			: m.limits_gateway_not_loaded_project()
	)}
{:else if !only && rows.every((r) => r.source === null)}
	<p>
		{subject === 'token' ? m.limits_no_limits_token() : m.limits_no_limits_project()}
	</p>
{:else}
	<DataTable caption={m.limits_in_effect()} {columns} {rows} rowKey={(r) => r.key} collapse="sm" />
{/if}
