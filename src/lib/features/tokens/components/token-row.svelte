<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { toast } from 'svelte-sonner';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import TokenConfirmDialog from '#lib/features/tokens/components/token-confirm-dialog.svelte';
	import RotateTokenDialog from '#lib/features/tokens/components/rotate-token-dialog.svelte';
	import RequestSparkline from '#lib/features/tokens/components/request-sparkline.svelte';
	import { formatDateTime, relativeTime } from '#lib/format.ts';
	import { scopeBadges } from '#lib/scopes.ts';
	import { tokenStatus, type Token } from '#lib/features/tokens/tokens.ts';
	import Ban from '@lucide/svelte/icons/ban';
	import Copy from '@lucide/svelte/icons/copy';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import Eye from '@lucide/svelte/icons/eye';
	import Pencil from '@lucide/svelte/icons/pencil';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import ScrollText from '@lucide/svelte/icons/scroll-text';
	import Trash2 from '@lucide/svelte/icons/trash-2';

	let {
		token,
		canManage,
		onEdit,
		series,
		showTeam = false,
		rotateMessage
	}: {
		token: Token;
		canManage: boolean;
		onEdit: (token: Token) => void;
		/** gateway requests per day over the last 7 days, oldest first */
		series: number[];
		/** prefix the scope with the team; off when the org has a single team */
		showTeam?: boolean;
		/** the last rotate attempt's error, shown inside this row's rotate dialog */
		rotateMessage?: string;
	} = $props();

	const st = $derived(tokenStatus(token));
	// an empty scope list is the gateway's "all endpoints", not "none"
	const endpoints = $derived(scopeBadges(token.scopes));
	const models = $derived(token.allowedModels);

	// theme status colours, not the Tailwind palette
	const STATUS_DOT: Record<string, string> = {
		active: 'bg-success',
		expired: 'bg-warning',
		revoked: 'bg-destructive'
	};

	let rotateOpen = $state(false);
	let revokeOpen = $state(false);
	let deleteOpen = $state(false);
	// a menu item can't be a submit button, so it submits this form instead
	let revealForm = $state<HTMLFormElement>();
	let revealing = $state(false);

	const projectPart = $derived(token.isSandbox ? 'My sandbox' : token.projectName);

	async function copyPrefix() {
		await navigator.clipboard.writeText(token.display);
		toast.success('Token prefix copied');
	}

	function viewRequests() {
		goto(`${resolve('/app/audit')}?token=${encodeURIComponent(token.id)}`);
	}

	const expiryText = $derived(token.expiresAt ? formatDateTime(token.expiresAt) : 'Never');
</script>

<Table.Row class="group">
	<Table.Cell class="min-w-0">
		<a href={resolve('/app/tokens/[id]', { id: token.id })} class="font-medium hover:underline">
			{token.name}
		</a>
		<div class="mt-0.5 flex items-center gap-1">
			<span
				title="Token prefix (the full token is shown only once at creation)"
				class="font-mono text-xs text-muted-foreground">{token.display}</span
			>
			<Button
				variant="ghost"
				size="icon"
				class="size-6 text-muted-foreground hover:text-foreground"
				aria-label="Copy token prefix"
				title="Copy token prefix"
				onclick={copyPrefix}
			>
				<Copy class="size-3" />
			</Button>
		</div>
	</Table.Cell>
	<Table.Cell class="text-muted-foreground">
		<span class="inline-flex flex-wrap items-center gap-x-1 text-sm">
			{#if showTeam && token.teamName}
				<span>{token.teamName}</span>
				<span class="text-muted-foreground/60">/</span>
			{/if}
			{#if token.isSandbox}
				<span>{projectPart}</span>
			{:else}
				<a href={resolve('/app/projects/[id]', { id: token.projectId })} class="hover:underline">
					{token.projectName}
				</a>
			{/if}
			<span class="text-muted-foreground/60">/</span>
			<span class="text-foreground/80">{token.environmentName}</span>
		</span>
	</Table.Cell>
	<Table.Cell>
		<Popover.Root>
			<Popover.Trigger
				class="cursor-pointer text-sm tabular-nums underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none"
			>
				{#if endpoints.length === 0}
					All endpoints
				{:else}
					{endpoints.length} {endpoints.length === 1 ? 'endpoint' : 'endpoints'}
				{/if}
			</Popover.Trigger>
			<Popover.Content align="start" class="w-64 space-y-3 p-3">
				<div>
					<p class="mb-2 text-xs font-medium text-muted-foreground">Endpoint access</p>
					{#if endpoints.length === 0}
						<p class="text-sm">All endpoints, including ones added later</p>
					{:else}
						<div class="flex flex-wrap gap-1">
							{#each endpoints as s (s)}<Badge variant="outline">{s}</Badge>{/each}
						</div>
					{/if}
				</div>
				<div>
					<p class="mb-2 text-xs font-medium text-muted-foreground">Models</p>
					{#if models.length === 0}
						<p class="text-sm">All models</p>
					{:else}
						<p class="font-mono text-xs break-all">{models.join(', ')}</p>
					{/if}
				</div>
			</Popover.Content>
		</Popover.Root>
	</Table.Cell>
	<Table.Cell class="text-sm text-muted-foreground tabular-nums">{expiryText}</Table.Cell>
	<Table.Cell>
		<div class="flex items-center gap-3">
			<span
				class="text-sm whitespace-nowrap text-muted-foreground"
				title={token.lastUsedAt ? formatDateTime(token.lastUsedAt) : undefined}
			>
				{relativeTime(token.lastUsedAt)}
			</span>
			<RequestSparkline values={series} label="Requests, last 7 days" />
		</div>
	</Table.Cell>
	<Table.Cell>
		<span class="inline-flex items-center gap-1.5 text-sm capitalize">
			<span class="size-1.5 rounded-full {STATUS_DOT[st.label]} {st.pulse ? 'dot-pulse' : ''}"
			></span>
			{st.label}
		</span>
	</Table.Cell>
	<Table.Cell class="text-right">
		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Button
						{...props}
						variant="ghost"
						size="icon"
						class="size-8 text-muted-foreground opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100 data-[state=open]:opacity-100"
						aria-label="Actions for token {token.name}"
					>
						<Ellipsis class="size-4" />
					</Button>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content align="end" class="min-w-44">
				{#if canManage && !token.revokedAt}
					<DropdownMenu.Item onSelect={() => (rotateOpen = true)}>
						<RefreshCw /> Rotate…
					</DropdownMenu.Item>
				{/if}
				<DropdownMenu.Item onSelect={viewRequests}>
					<ScrollText /> View requests
				</DropdownMenu.Item>
				{#if canManage}
					{#if !token.revokedAt}
						<DropdownMenu.Item onSelect={() => onEdit(token)}>
							<Pencil /> Edit
						</DropdownMenu.Item>
						{#if token.recopyable}
							<DropdownMenu.Item disabled={revealing} onSelect={() => revealForm?.requestSubmit()}>
								<Eye /> Reveal & copy
							</DropdownMenu.Item>
						{/if}
						<DropdownMenu.Separator />
						<DropdownMenu.Item variant="destructive" onSelect={() => (revokeOpen = true)}>
							<Ban /> Revoke
						</DropdownMenu.Item>
					{/if}
					<DropdownMenu.Item variant="destructive" onSelect={() => (deleteOpen = true)}>
						<Trash2 /> Delete
					</DropdownMenu.Item>
				{/if}
			</DropdownMenu.Content>
		</DropdownMenu.Root>

		{#if canManage}
			{#if token.recopyable && !token.revokedAt}
				<form
					bind:this={revealForm}
					method="post"
					action="?/reveal"
					class="hidden"
					use:enhance={() => {
						revealing = true;
						return async ({ update }) => {
							try {
								await update({ reset: false });
							} finally {
								revealing = false;
							}
						};
					}}
				>
					<input type="hidden" name="id" value={token.id} />
				</form>
			{/if}
			<RotateTokenDialog
				open={rotateOpen}
				onClose={() => (rotateOpen = false)}
				action="?/rotate"
				tokenId={token.id}
				tokenName={token.name}
				message={rotateMessage}
			/>
			<TokenConfirmDialog
				bind:open={revokeOpen}
				action="?/revoke"
				tokenId={token.id}
				title={`Revoke “${token.name}”?`}
				description="Any project still using this token will immediately fail to authenticate. This can't be undone."
				actionLabel="Revoke token"
				pendingLabel="Revoking…"
			/>
			<TokenConfirmDialog
				bind:open={deleteOpen}
				action="?/delete"
				tokenId={token.id}
				title={`Delete “${token.name}”?`}
				description="This permanently removes the token and its configuration. Audit-log history is kept but no longer linked to this token. This can't be undone."
				actionLabel="Delete token"
				pendingLabel="Deleting…"
			/>
		{/if}
	</Table.Cell>
</Table.Row>
