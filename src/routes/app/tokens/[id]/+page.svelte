<script lang="ts">
	import { resolve } from '$app/paths';
	import ProjectMark from '#lib/components/brand/project-mark.svelte';
	import RelativeTime from '#lib/components/data/relative-time.svelte';
	import RowMenu from '#lib/components/data/row-menu.svelte';
	import SkeletonLines from '#lib/components/data/skeleton-lines.svelte';
	import StatusMark from '#lib/components/data/status-mark.svelte';
	import Notice from '#lib/components/layout/notice.svelte';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import Section from '#lib/components/layout/section.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import ConnectSnippets from '#lib/features/connect/connect-snippets.svelte';
	import { settled } from '#lib/features/connect/settled.svelte.ts';
	import LimitsEditor from '#lib/features/limits/limits-editor.svelte';
	import LimitsInEffect from '#lib/features/limits/limits-in-effect.svelte';
	import LinkTabs from '#lib/features/teams/link-tabs.svelte';
	import TokenDialogs, {
		tokenMenu,
		type TokenTask
	} from '#lib/features/tokens/token-dialogs.svelte';
	import TokenOverview from '#lib/features/tokens/token-overview.svelte';
	import { endpointsText, expiresSoon } from '#lib/features/tokens/tokens.ts';

	let { data } = $props();

	let task = $state<TokenTask | null>(null);
	const token = $derived(data.token);
	const connect = settled(() => data.connect);

	const base = $derived(resolve('/app/tokens/[id]', { id: token.id }));
	const tabs = $derived([
		{ label: 'Overview', href: base, current: data.tab === 'overview' },
		{ label: 'Limits', href: `${base}?tab=limits`, current: data.tab === 'limits' },
		...(token.status === 'revoked'
			? []
			: [{ label: 'Connect', href: `${base}?tab=connect`, current: data.tab === 'connect' }])
	]);
	const menu = $derived(tokenMenu(token, (next) => (task = next), { edit: false }));
	const edit = () => (task = { kind: 'edit', token });
</script>

<svelte:head><title>{token.name} · Tokens · uprox</title></svelte:head>

<PageShell>
	<PageHeader title={token.name} back={{ href: resolve('/app/tokens'), label: 'Tokens' }}>
		{#snippet meta()}
			{#if token.status !== 'active'}
				<StatusMark
					status={token.status === 'expired' ? 'attention' : 'off'}
					label={token.status === 'expired' ? 'Expired' : 'Revoked'}
				/>
			{/if}
			<code class="break-all">{token.display}</code>
			{#if data.showProjects}
				<div class="flex min-w-0 items-center gap-2.5">
					<ProjectMark name={token.projectName} class="size-5" />
					<a
						href={resolve('/app/projects/[id]', { id: token.projectId })}
						class="min-w-0 text-foreground underline-offset-4 hover:underline"
					>
						{token.projectName}
					</a>
				</div>
			{/if}
			<span>{token.environment}</span>
			{#if token.endpoints.length}<span>{endpointsText(token.endpoints)}</span>{/if}
			<span>
				Created <RelativeTime value={token.createdAt} />{token.createdByName
					? ` by ${token.createdByName}`
					: ''}
			</span>
			<span>
				{#if token.lastUsedAt}Last used <RelativeTime value={token.lastUsedAt} />{:else}Never used{/if}
			</span>
			{#if token.status === 'active'}
				<span class={expiresSoon(token) ? 'text-attention-ink' : ''}>
					{#if token.expiresAt}Expires <RelativeTime value={token.expiresAt} />{:else}Never expires{/if}
				</span>
			{/if}
		{/snippet}
		{#snippet action()}
			{#if token.writable}
				<Button onclick={edit}>Edit</Button>
				<RowMenu name={token.name} actions={menu} />
			{/if}
		{/snippet}
	</PageHeader>

	{#if token.status === 'revoked'}
		<Notice title="This token is revoked">
			Revoked <RelativeTime value={token.revokedAt} />. Calls with this token get a 401.
		</Notice>
	{:else if token.status === 'expired'}
		<Notice tone="attention" title="This token has expired">
			Expired <RelativeTime value={token.expiresAt} />. {token.writable
				? 'Set a new expiry to use it again.'
				: 'Calls with this token get a 401.'}
			{#snippet action()}
				{#if token.writable}
					<Button variant="outline" size="sm" class="border-edge" onclick={edit}>Edit</Button>
				{/if}
			{/snippet}
		</Notice>
	{/if}

	<LinkTabs label="Token pages" {tabs} />

	{#if data.overview}
		{#key token.id}<TokenOverview tokenId={token.id} overview={data.overview} />{/key}
	{:else if data.limits}
		<!-- the line under the tabs already separates the first section -->
		<div class="grid gap-10 *:first:border-t-0 *:first:pt-0 max-md:[&_td]:w-auto!">
			{#if data.limits.effective}
				<Section title="In effect" description="What the gateway applies to this token now.">
					<LimitsInEffect
						result={data.limits.effective}
						connections={data.limits.editor.connections}
						scope={{ type: 'project', projectId: token.projectId, teamId: token.teamId }}
					/>
				</Section>
			{/if}
			<Section title="Limits of this token">
				<LimitsEditor
					level="token"
					name={token.name}
					limits={data.limits.stored}
					parents={data.limits.parents}
					connections={data.limits.editor.connections}
					models={data.limits.editor.models}
					aliases={data.limits.editor.aliases}
					spent={data.limits.editor.spent}
					unpriced={data.limits.editor.unpriced}
					readonly={data.limits.readonly}
				/>
			</Section>
		</div>
	{:else}
		<div class="max-w-3xl">
			{#if connect.current}
				<ConnectSnippets
					baseUrl={data.gatewayUrl}
					models={connect.current.models}
					aliases={connect.current.aliases}
					defaultModel={connect.current.defaultModel}
					hasConnection={connect.current.hasConnection}
				/>
				<p class="mt-4 text-muted-foreground">
					Replace <code>YOUR_TOKEN</code> with the token.
					{#if token.writable}
						{token.recopyable
							? 'Lost it? Show it from the menu.'
							: 'Lost it? Rotate it to get a new one.'}
					{/if}
				</p>
			{:else}
				<div class="min-h-96"><SkeletonLines lines={6} /></div>
			{/if}
		</div>
	{/if}
</PageShell>

<TokenDialogs bind:task projects={data.projects} defaults={data.defaults} />
