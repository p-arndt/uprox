<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { onMount } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { settled } from '#lib/features/connect/settled.svelte.ts';
	import ConnectDialog from '#lib/features/connections/connect-dialog.svelte';
	import ProviderList from '#lib/features/connections/provider-list.svelte';
	import { fetchRequestPage } from '#lib/features/requests/fetch-page.ts';
	import { startPolling } from '#lib/features/requests/poller.ts';
	import TokenCreated from '#lib/features/tokens/token-created.svelte';
	import type { TokenSecret } from '#lib/features/tokens/token-form.ts';
	import { connectedText, currentStep } from './first-run';
	import type { FirstRunData } from './first-run.server';
	import FirstTokenForm from './first-token-form.svelte';
	import LostToken from './lost-token.svelte';
	import SetupStep from './setup-step.svelte';

	let { data }: { data: FirstRunData } = $props();

	const models = settled(() => data.models);
	// The secret stays in this component. A reload forgets it, see LostToken.
	let secret = $state.raw<(TokenSecret & { rotated: boolean }) | null>(null);
	let provider = $state<string | null>(null);
	let connecting = $state(false);
	let justConnected = $state(false);
	let arrived = $state(false);

	const step = $derived(
		currentStep({
			connection: data.connections.length > 0,
			token: secret !== null || data.token !== null
		})
	);
	const stateOf = (number: number, finished: boolean) =>
		number === step ? 'current' : finished ? 'done' : 'later';
	const tokenName = $derived(secret?.name ?? data.token?.name);

	async function created(token: TokenSecret) {
		secret = { ...token, rotated: false };
		await refreshAll();
	}

	onMount(() => {
		// Any successful request ends the setup, whichever token it came with.
		const stop = startPolling({
			intervalMs: 2_000,
			maxMs: 60 * 60_000,
			maxFailures: Infinity,
			run: async (signal) => {
				const { entries } = await fetchRequestPage({ status: 'ok' }, signal);
				if (entries.length === 0) return;
				arrived = true;
				stop();
			}
		});
		return stop;
	});
</script>

<PageShell width="narrow">
	<PageHeader title={m.overview_setup_title()}>
		{#snippet action()}
			{#if !arrived}
				<Button variant="ghost" href="{resolve('/app')}?overview=1">{m.overview_skip()}</Button>
			{/if}
		{/snippet}
	</PageHeader>

	<div>
		<ol>
			<SetupStep
				number={1}
				title={m.nav_connect_provider()}
				state={stateOf(1, data.connections.length > 0)}
				result={data.connections.length
					? connectedText(
							data.connections.map((c) => c.label),
							models.current
						)
					: undefined}
			>
				{#if data.providers}
					<p class="mb-4 text-muted-foreground">{m.overview_forwards()}</p>
					<ProviderList
						providers={data.providers}
						onselect={(id) => {
							provider = id;
							connecting = true;
						}}
					/>
				{:else}
					<p class="text-muted-foreground">{m.overview_no_provider()}</p>
				{/if}
			</SetupStep>

			<SetupStep
				number={2}
				title={m.requests_create_token()}
				state={stateOf(2, tokenName !== undefined)}
				result={m.overview_token_created({ name: tokenName ?? '' })}
			>
				{#if data.projects.length}
					<p class="mb-4 text-muted-foreground">
						{m.overview_token_note()}
					</p>
					<FirstTokenForm projects={data.projects} focus={justConnected} oncreated={created} />
				{:else}
					<p class="text-muted-foreground">{m.overview_ask_developer()}</p>
				{/if}
			</SetupStep>

			<SetupStep number={3} title={m.overview_step_request()} state={stateOf(3, false)}>
				<div class="pt-3">
					{#if secret}
						{#key secret.plaintext}
							<TokenCreated
								token={secret}
								title={secret.rotated
									? m.overview_token_new_for({ name: secret.name })
									: m.overview_token_created_title()}
								recopyable={secret.rotated ? (data.token?.recopyable ?? false) : data.recopyable}
								connect={data.connect}
								inline
							/>
						{/key}
					{:else if data.token}
						<LostToken
							token={data.token}
							connect={data.connect}
							onrotated={(token) => (secret = { ...token, rotated: true })}
						/>
					{/if}
				</div>
			</SetupStep>
		</ol>
		<div role="status">
			{#if arrived}
				<div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 pt-5">
					<p class="text-base font-semibold">{m.overview_first_arrived()}</p>
					<Button href="{resolve('/app')}?overview=1">{m.overview_go_to()}</Button>
				</div>
			{/if}
		</div>
	</div>
</PageShell>

{#if data.providers}
	<ConnectDialog
		bind:open={connecting}
		bind:provider
		providers={data.providers}
		existing={data.connections}
		onconnected={() => (justConnected = true)}
	/>
{/if}
