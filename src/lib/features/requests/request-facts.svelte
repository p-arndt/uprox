<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ModelMark from '#lib/components/brand/model-mark.svelte';
	import ProjectMark from '#lib/components/brand/project-mark.svelte';
	import Count from '#lib/components/data/count.svelte';
	import DefinitionList from '#lib/components/data/definition-list.svelte';
	import Definition from '#lib/components/data/definition.svelte';
	import { formatDuration, formatUsd } from '#lib/format.ts';
	import { can } from '#lib/permissions.ts';
	import { endpointLabel } from '#lib/scopes.ts';
	import { formatCost } from './money';
	import { costKind } from './outcome';
	import type { RequestEntry } from './types';

	let { entry }: { entry: RequestEntry } = $props();

	const bindings = $derived(page.data.bindings ?? []);
	const kind = $derived(costKind(entry));
	const model = $derived(entry.model ?? entry.requestedModel);
	const hasTokens = $derived(entry.inputTokens !== null || entry.outputTokens !== null);
	const LINK = 'text-primary underline-offset-4 hover:underline';
</script>

{#snippet group(id: string, title: string, content: import('svelte').Snippet)}
	<section aria-labelledby={id} class="border-t pt-4">
		<h3 {id} class="mb-3 font-semibold">{title}</h3>
		{@render content()}
	</section>
{/snippet}

{#snippet route()}
	<DefinitionList>
		<Definition term={m.request_term_requested_model()}>
			{entry.requestedModel ?? '—'}
		</Definition>
		<Definition term={m.request_term_sent_as()}>
			<span class="flex min-w-0 items-center gap-2.5">
				{#if entry.model}<ModelMark model={entry.model} class="size-5 rounded-md" />{/if}
				{entry.model ?? '—'}
			</span>
		</Definition>
		<Definition term={m.request_term_connection()}>
			{#if !entry.connectionId}
				{m.request_none_chosen()}
			{:else if entry.connectionLabel && can(bindings, 'connections.write')}
				<a href={resolve('/app/connections')} class={LINK}>{entry.connectionLabel}</a>
			{:else}
				{entry.connectionLabel ?? m.request_connection_deleted()}
			{/if}
		</Definition>
		<Definition term={m.request_term_endpoint()} note={entry.route}>
			{endpointLabel(entry.endpoint)}
		</Definition>
		<Definition term={m.request_term_streamed()}>
			{entry.streamed ? m.request_yes() : m.request_no()}
		</Definition>
		{#if entry.translated}
			<Definition term={m.request_term_translated()}>{m.request_translated_yes()}</Definition>
		{/if}
	</DefinitionList>
{/snippet}

{#snippet caller()}
	<DefinitionList>
		{#if page.data.showTeams}
			<Definition term={m.request_term_team()}>
				{entry.teamName ?? m.request_team_deleted()}
			</Definition>
		{/if}
		{#if page.data.showProjects}
			<Definition term={m.request_term_project()}>
				{#if entry.projectName}
					<span class="flex min-w-0 items-center gap-2.5">
						<ProjectMark name={entry.projectName} class="size-5" />
						<span>{entry.projectName}</span>
					</span>
				{:else}
					{m.request_project_deleted()}
				{/if}
			</Definition>
		{/if}
		<Definition term={m.request_term_token()}>
			{#if entry.tokenName}
				<a href={resolve('/app/tokens/[id]', { id: entry.tokenId })} class={LINK}>
					{entry.tokenName}
				</a>
			{:else}
				{m.request_token_deleted()}
			{/if}
		</Definition>
		<Definition term={m.request_term_environment()}>{entry.environment}</Definition>
		<Definition term={m.request_term_ip()}>{entry.ip ?? '—'}</Definition>
	</DefinitionList>
{/snippet}

{#snippet usage()}
	{#if kind === 'cached'}
		<p>{m.request_cached_saved({ amount: formatCost(entry.savedUsd ?? 0) })}</p>
	{:else if !hasTokens && kind === 'none'}
		<p class="text-muted-foreground">{m.request_no_tokens_used()}</p>
	{:else}
		<DefinitionList>
			<Definition term={m.request_term_input()}>
				<Count value={entry.inputTokens} unit={[m.request_unit_token(), m.request_unit_tokens()]} />
			</Definition>
			{#if entry.cacheReadTokens}
				<Definition term={m.request_term_cache_read()}>
					<Count value={entry.cacheReadTokens} />
				</Definition>
			{/if}
			{#if entry.cacheWriteTokens}
				<Definition term={m.request_term_cache_write()}>
					<Count value={entry.cacheWriteTokens} />
				</Definition>
			{/if}
			<Definition term={m.request_term_output()}>
				<Count
					value={entry.outputTokens}
					unit={[m.request_unit_token(), m.request_unit_tokens()]}
				/>
			</Definition>
			{#if kind === 'priced'}
				<Definition term={m.request_term_cost()}>{formatUsd(entry.costUsd)}</Definition>
			{/if}
		</DefinitionList>
		{#if kind === 'unpriced' && model}
			<p class="mt-3">
				{m.request_no_price({ model })}
				{#if can(bindings, 'prices.write')}
					<a href="{resolve('/app/models')}?price={encodeURIComponent(model)}" class={LINK}>
						{m.request_set_price()}
					</a>
				{/if}
			</p>
		{/if}
	{/if}
{/snippet}

{#snippet timing()}
	<DefinitionList>
		<Definition term={m.request_term_first_byte()}>{formatDuration(entry.firstByteMs)}</Definition>
		<Definition term={m.request_term_total()}>{formatDuration(entry.latencyMs)}</Definition>
	</DefinitionList>
{/snippet}

{@render group('request-route', m.request_group_route(), route)}
{@render group('request-caller', m.request_group_caller(), caller)}
{@render group('request-usage', m.request_group_usage(), usage)}
{@render group('request-timing', m.request_group_timing(), timing)}
<p class="border-t pt-4 text-muted-foreground">{m.request_no_prompts()}</p>
