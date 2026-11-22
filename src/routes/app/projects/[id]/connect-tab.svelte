<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import ConnectSnippets from '#lib/features/tokens/components/connect-snippets.svelte';
	import { tokenStatus, type Token } from '#lib/features/tokens/tokens.ts';
	import Plug from '@lucide/svelte/icons/plug';
	import { hubHref } from './hub.ts';

	// Snippets never carry a secret: the placeholder stands in for it, and the
	// token named here is the one whose secret the user should paste.
	const PLACEHOLDER = 'uprox_live_…';

	let {
		tokens,
		envName,
		envSlug,
		base
	}: {
		/** the selected environment's tokens */
		tokens: Token[];
		envName: string;
		envSlug: string;
		base: string;
	} = $props();

	const active = $derived(tokens.filter((t) => tokenStatus(t).label === 'active'));
	let chosenId = $state<string | null>(null);
	const chosen = $derived(active.find((t) => t.id === chosenId) ?? active[0]);
</script>

<div class="space-y-4">
	<div class="space-y-1">
		<h2 class="text-sm font-medium">Connect to {envName}</h2>
		<p class="text-sm text-muted-foreground">
			Point your client at uprox and put a token from this environment in place of the placeholder.
		</p>
	</div>

	{#if chosen}
		<div class="flex flex-wrap items-center gap-2" role="group" aria-label="Token for the snippets">
			{#each active as t (t.id)}
				<Button
					size="sm"
					variant={t.id === chosen.id ? 'secondary' : 'outline'}
					aria-pressed={t.id === chosen.id}
					onclick={() => (chosenId = t.id)}
				>
					{t.name}
				</Button>
			{/each}
		</div>
		<p class="text-sm text-muted-foreground">
			Replace <code class="rounded bg-muted px-1.5 py-0.5">{PLACEHOLDER}</code> with the secret of
			<span class="font-medium text-foreground">{chosen.name}</span>
			<span class="mono-data text-xs">({chosen.display})</span>. A secret is shown only once, when
			the token is created.
		</p>
	{:else}
		<EmptyState
			icon={Plug}
			title={`No active token in ${envName}`}
			description="The snippets below work once a token from this environment exists."
		>
			<Button href={hubHref(base, 'tokens', envSlug)} size="sm">Go to tokens</Button>
		</EmptyState>
	{/if}

	<div class="tile p-5">
		<ConnectSnippets token={PLACEHOLDER} />
	</div>
</div>
