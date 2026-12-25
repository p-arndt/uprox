<script lang="ts">
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import { aroundSlot, SLOT } from '#lib/i18n.ts';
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
	const createdParts = $derived(
		aroundSlot(
			token.createdByName
				? m.tokens_meta_created_by({ time: SLOT, name: token.createdByName })
				: m.tokens_meta_created({ time: SLOT })
		)
	);
	const usedParts = $derived(aroundSlot(m.tokens_meta_last_used({ time: SLOT })));
	const expiresParts = $derived(aroundSlot(m.tokens_meta_expires({ time: SLOT })));
	const revokedParts = $derived(aroundSlot(m.tokens_notice_revoked({ time: SLOT })));
	const expiredParts = $derived(
		aroundSlot(
			m.tokens_notice_expired({
				time: SLOT,
				next: token.writable ? m.tokens_notice_set_expiry() : m.tokens_notice_calls_401()
			})
		)
	);
	const replaceParts = $derived(aroundSlot(m.tokens_replace_placeholder({ code: SLOT })));
	const connect = settled(() => data.connect);

	const base = $derived(resolve('/app/tokens/[id]', { id: token.id }));
	const tabs = $derived([
		{ label: m.nav_overview(), href: base, current: data.tab === 'overview' },
		{ label: m.tokens_tab_limits(), href: `${base}?tab=limits`, current: data.tab === 'limits' },
		...(token.status === 'revoked'
			? []
			: [
					{
						label: m.tokens_tab_connect(),
						href: `${base}?tab=connect`,
						current: data.tab === 'connect'
					}
				])
	]);
	const menu = $derived(tokenMenu(token, (next) => (task = next), { edit: false }));
	const edit = () => (task = { kind: 'edit', token });
</script>

<svelte:head><title>{m.tokens_detail_title({ name: token.name })}</title></svelte:head>

<PageShell>
	<PageHeader title={token.name} back={{ href: resolve('/app/tokens'), label: m.nav_tokens() }}>
		{#snippet meta()}
			{#if token.status !== 'active'}
				<StatusMark
					status={token.status === 'expired' ? 'attention' : 'off'}
					label={token.status === 'expired' ? m.tokens_status_expired() : m.tokens_status_revoked()}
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
				{createdParts[0]}<RelativeTime value={token.createdAt} />{createdParts[1]}
			</span>
			<span>
				{#if token.lastUsedAt}{usedParts[0]}<RelativeTime
						value={token.lastUsedAt}
					/>{usedParts[1]}{:else}{m.tokens_meta_never_used()}{/if}
			</span>
			{#if token.status === 'active'}
				<span class={expiresSoon(token) ? 'text-attention-ink' : ''}>
					{#if token.expiresAt}{expiresParts[0]}<RelativeTime
							value={token.expiresAt}
						/>{expiresParts[1]}{:else}{m.tokens_expiry_never_expires()}{/if}
				</span>
			{/if}
		{/snippet}
		{#snippet action()}
			{#if token.writable}
				<Button onclick={edit}>{m.tokens_edit()}</Button>
				<RowMenu name={token.name} actions={menu} />
			{/if}
		{/snippet}
	</PageHeader>

	{#if token.status === 'revoked'}
		<Notice title={m.tokens_notice_revoked_title()}>
			{revokedParts[0]}<RelativeTime value={token.revokedAt} />{revokedParts[1]}
		</Notice>
	{:else if token.status === 'expired'}
		<Notice tone="attention" title={m.tokens_notice_expired_title()}>
			{expiredParts[0]}<RelativeTime value={token.expiresAt} />{expiredParts[1]}
			{#snippet action()}
				{#if token.writable}
					<Button variant="outline" size="sm" class="border-edge" onclick={edit}>
						{m.tokens_edit()}
					</Button>
				{/if}
			{/snippet}
		</Notice>
	{/if}

	<LinkTabs label={m.tokens_pages_label()} {tabs} />

	{#if data.overview}
		{#key token.id}<TokenOverview tokenId={token.id} overview={data.overview} />{/key}
	{:else if data.limits}
		<!-- the line under the tabs already separates the first section -->
		<div class="grid gap-10 *:first:border-t-0 *:first:pt-0 max-md:[&_td]:w-auto!">
			{#if data.limits.effective}
				<Section title={m.tokens_in_effect()} description={m.tokens_in_effect_desc()}>
					<LimitsInEffect
						result={data.limits.effective}
						connections={data.limits.editor.connections}
						scope={{ type: 'project', projectId: token.projectId, teamId: token.teamId }}
					/>
				</Section>
			{/if}
			<Section title={m.tokens_limits_of_token()}>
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
					{replaceParts[0]}<code>YOUR_TOKEN</code>{replaceParts[1]}
					{#if token.writable}
						{token.recopyable ? m.tokens_lost_show() : m.tokens_lost_rotate()}
					{/if}
				</p>
			{:else}
				<div class="min-h-96"><SkeletonLines lines={6} /></div>
			{/if}
		</div>
	{/if}
</PageShell>

<TokenDialogs bind:task projects={data.projects} defaults={data.defaults} />
