<script lang="ts">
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
		<Definition term="Requested model">
			<span class="font-mono">{entry.requestedModel ?? '—'}</span>
		</Definition>
		<Definition term="Sent as">
			<span class="flex min-w-0 items-center gap-2.5">
				{#if entry.model}<ModelMark model={entry.model} class="size-5 rounded-md" />{/if}
				<span class="font-mono">{entry.model ?? '—'}</span>
			</span>
		</Definition>
		<Definition term="Connection">
			{#if !entry.connectionId}
				None chosen
			{:else if entry.connectionLabel && can(bindings, 'connections.write')}
				<a href={resolve('/app/connections')} class={LINK}>{entry.connectionLabel}</a>
			{:else}
				{entry.connectionLabel ?? 'Deleted connection'}
			{/if}
		</Definition>
		<Definition term="Endpoint" note={entry.route}>{endpointLabel(entry.endpoint)}</Definition>
		<Definition term="Streamed">{entry.streamed ? 'Yes' : 'No'}</Definition>
		{#if entry.translated}
			<Definition term="Format translated">Yes, the provider speaks another format</Definition>
		{/if}
	</DefinitionList>
{/snippet}

{#snippet caller()}
	<DefinitionList>
		{#if page.data.showTeams}
			<Definition term="Team">{entry.teamName ?? 'Deleted team'}</Definition>
		{/if}
		{#if page.data.showProjects}
			<Definition term="Project">
				{#if entry.projectName}
					<span class="flex min-w-0 items-center gap-2.5">
						<ProjectMark name={entry.projectName} class="size-5" />
						<span>{entry.projectName}</span>
					</span>
				{:else}
					Deleted project
				{/if}
			</Definition>
		{/if}
		<Definition term="Token">
			{#if entry.tokenName}
				<a href={resolve('/app/tokens/[id]', { id: entry.tokenId })} class={LINK}>
					{entry.tokenName}
				</a>
			{:else}
				Deleted token
			{/if}
		</Definition>
		<Definition term="Environment">{entry.environment}</Definition>
		<Definition term="IP address">{entry.ip ?? '—'}</Definition>
	</DefinitionList>
{/snippet}

{#snippet usage()}
	{#if kind === 'cached'}
		<p>Answered from the uprox cache. Saved {formatCost(entry.savedUsd ?? 0)}.</p>
	{:else if !hasTokens && kind === 'none'}
		<p class="text-muted-foreground">No tokens were used.</p>
	{:else}
		<DefinitionList>
			<Definition term="Input">
				<Count value={entry.inputTokens} unit={['token', 'tokens']} />
			</Definition>
			{#if entry.cacheReadTokens}
				<Definition term="of which cache read"><Count value={entry.cacheReadTokens} /></Definition>
			{/if}
			{#if entry.cacheWriteTokens}
				<Definition term="of which cache write">
					<Count value={entry.cacheWriteTokens} />
				</Definition>
			{/if}
			<Definition term="Output">
				<Count value={entry.outputTokens} unit={['token', 'tokens']} />
			</Definition>
			{#if kind === 'priced'}
				<Definition term="Cost">{formatUsd(entry.costUsd)}</Definition>
			{/if}
		</DefinitionList>
		{#if kind === 'unpriced' && model}
			<p class="mt-3">
				No price is set for <span class="font-mono">{model}</span>, so this request does not count
				towards budgets.
				{#if can(bindings, 'prices.write')}
					<a href="{resolve('/app/models')}?price={encodeURIComponent(model)}" class={LINK}>
						Set price
					</a>
				{/if}
			</p>
		{/if}
	{/if}
{/snippet}

{#snippet timing()}
	<DefinitionList>
		<Definition term="First byte">{formatDuration(entry.firstByteMs)}</Definition>
		<Definition term="Total">{formatDuration(entry.latencyMs)}</Definition>
	</DefinitionList>
{/snippet}

{@render group('request-route', 'Route', route)}
{@render group('request-caller', 'Caller', caller)}
{@render group('request-usage', 'Usage and cost', usage)}
{@render group('request-timing', 'Timing', timing)}
<p class="border-t pt-4 text-muted-foreground">uprox does not store prompts or answers.</p>
