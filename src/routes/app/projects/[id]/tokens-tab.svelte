<script lang="ts">
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { toast } from 'svelte-sonner';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import TokenRow from '#lib/features/tokens/components/token-row.svelte';
	import EditTokenDialog, {
		type EditTokenValues
	} from '#lib/features/tokens/components/edit-token-dialog.svelte';
	import SecretDialog from '#lib/features/tokens/components/secret-dialog.svelte';
	import type { EnvironmentOption } from '#lib/features/tokens/components/token-form.svelte';
	import { SANDBOX_CHOICE } from '#lib/features/tokens/token-helpers.ts';
	import type { RevealedSecret, Token } from '#lib/features/tokens/tokens.ts';
	import {
		inlineLimitsFromRow,
		type InlineLimitRow
	} from '#lib/features/templates/inline-limits.ts';
	import type {
		InstanceDefaults,
		ProjectLayerRow
	} from '#lib/features/templates/effective-config.ts';
	import Key from '@lucide/svelte/icons/key-round';
	import Plus from '@lucide/svelte/icons/plus';
	import { actionError, partitionTokens, type ActionResult } from '../project-display';

	/** the token actions' results, as the shared token handlers return them */
	type TokenResult = ActionResult & {
		name?: string;
		revealed?: Omit<RevealedSecret, 'recopyable'>;
		rotated?: RevealedSecret;
	};

	let {
		tokens,
		envName,
		projectId,
		project,
		environments,
		templates,
		providers,
		defaults,
		modelSuggestions,
		sandboxDays,
		canManage,
		canIssue,
		requestDaily,
		form
	}: {
		/** the selected environment's tokens, revoked ones included */
		tokens: Token[];
		envName: string;
		projectId: string;
		project: ProjectLayerRow & { name: string; type: string };
		environments: EnvironmentOption[];
		templates: (InlineLimitRow & { id: string; name: string })[];
		providers: { id: string; label: string }[];
		defaults: InstanceDefaults;
		modelSuggestions: string[];
		sandboxDays: number | undefined;
		canManage: boolean;
		canIssue: boolean;
		/** 7-day request counts per token id, for the row sparklines */
		requestDaily: Record<string, number[]>;
		form: TokenResult | null | undefined;
	} = $props();

	// Tab panels stay mounted while hidden, so this runs on every hub result: keep it to token actions.
	const TOKEN_ACTIONS = new Set(['update', 'reveal', 'rotate', 'revoke', 'delete']);
	// a row with no traffic still needs a full week of bars, or its sparkline has no width
	const NO_REQUESTS = Array.from({ length: 7 }, () => 0);

	let editing = $state<EditTokenValues | null>(null);
	let secret = $state<RevealedSecret | null>(null);
	let showInactive = $state(false);
	// the result whose edit dialog the user closed; its error must not reappear on reopen
	let dismissed = $state<TokenResult | null>(null);
	const editMessage = $derived(actionError(form, 'update', dismissed));
	// a rotate failure is shown inside the row's own rotate dialog
	const rotateMessage = $derived(actionError(form, 'rotate'));

	const parts = $derived(partitionTokens(tokens));
	const visibleTokens = $derived(
		showInactive ? [...parts.active, ...parts.inactive] : parts.active
	);
	const issueHref = $derived(`${resolve('/app/tokens')}?issue=${encodeURIComponent(projectId)}`);

	function startEdit(t: Token) {
		dismissed = null;
		editing = {
			id: t.id,
			name: t.name,
			projectId: t.isSandbox && sandboxDays !== undefined ? SANDBOX_CHOICE : t.projectId,
			environmentId: t.environmentId,
			scopes: [...t.scopes],
			...inlineLimitsFromRow(t),
			expiresAt: t.expiresAt,
			recopyable: t.recopyable
		};
	}

	// A re-copy shows the stored secret again, a saved edit closes its dialog, and
	// every other outcome is a toast (a failed edit shows inside its dialog instead).
	$effect(() => {
		const result = form;
		untrack(() => {
			if (!result?.action || !TOKEN_ACTIONS.has(result.action)) return;
			if (result.revealed) secret = { ...result.revealed, recopyable: true };
			if (result.rotated) secret = result.rotated;
			if (result.action === 'update' && result.success) editing = null;
			if (result.success && result.action === 'revoke') toast.success(`Revoked “${result.name}”`);
			if (result.success && result.action === 'delete') toast.success(`Deleted “${result.name}”`);
			if (result.message && result.action !== 'update' && result.action !== 'rotate') {
				toast.error(result.message);
			}
		});
	});
</script>

<div class="space-y-3">
	<div class="flex flex-wrap items-end justify-between gap-3">
		<div class="space-y-1">
			<h2 class="text-sm font-medium">Tokens in {envName}</h2>
			<p class="mono-data text-muted-foreground">
				{parts.active.length} active of {tokens.length} issued to this environment
			</p>
		</div>
		{#if canIssue}
			<Button href={issueHref} size="sm"><Plus class="size-4" /> New token</Button>
		{/if}
	</div>

	{#if tokens.length === 0}
		<EmptyState
			icon={Key}
			title={`No tokens in ${envName} yet`}
			description="A token authenticates a client against this environment's limits and budget."
		>
			{#if canIssue}
				<Button href={issueHref} size="sm"><Plus class="size-4" /> New token</Button>
			{:else}
				<p class="text-sm text-muted-foreground">Ask an admin to issue one.</p>
			{/if}
		</EmptyState>
	{:else}
		<div class="data-table">
			<Table.Root>
				<Table.Header>
					<Table.Row>
						<Table.Head>Name</Table.Head>
						<Table.Head class="hidden md:table-cell">Token</Table.Head>
						<Table.Head>Scope</Table.Head>
						<Table.Head>Endpoints</Table.Head>
						<Table.Head class="hidden md:table-cell">Models</Table.Head>
						<Table.Head class="hidden md:table-cell">Last used</Table.Head>
						<Table.Head>Status</Table.Head>
						<Table.Head class="w-12"><span class="sr-only">Actions</span></Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each visibleTokens as t (t.id)}
						<TokenRow
							token={t}
							{canManage}
							onEdit={startEdit}
							series={requestDaily[t.id] ?? NO_REQUESTS}
							{rotateMessage}
						/>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>
		{#if parts.inactive.length > 0}
			<Button
				variant="ghost"
				size="sm"
				class="text-muted-foreground"
				aria-expanded={showInactive}
				onclick={() => (showInactive = !showInactive)}
			>
				{showInactive
					? 'Hide inactive'
					: `Show ${parts.inactive.length} inactive (revoked or expired)`}
			</Button>
		{/if}
	{/if}
</div>

<SecretDialog
	{secret}
	onClose={() => {
		secret = null;
	}}
/>

<EditTokenDialog
	{editing}
	onClose={() => {
		dismissed = form ?? null;
		editing = null;
	}}
	{templates}
	{providers}
	projects={[project]}
	{environments}
	{defaults}
	{modelSuggestions}
	{sandboxDays}
	message={editMessage}
/>
