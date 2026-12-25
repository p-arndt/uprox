<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { untrack } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import type { FirstRunData } from '#lib/features/overview/first-run.server.ts';
	import FirstRun from '#lib/features/overview/first-run.svelte';
	import Overview from '#lib/features/overview/overview.svelte';

	let { data } = $props();

	// The setup shows the secret of a new token. A reload of the data that finds the first
	// request must not replace it; only going somewhere does.
	let setup = $state.raw<FirstRunData | null>(untrack(() => data.setup ?? null));
	$effect.pre(() => {
		if (data.setup) setup = data.setup;
	});
	afterNavigate(({ shallow }) => {
		if (!shallow) setup = data.setup ?? null;
	});
</script>

<svelte:head>
	<title>{setup ? m.overview_setup_title() : m.nav_overview()} · uprox</title>
</svelte:head>

{#if setup}
	<FirstRun data={setup} />
{:else if data.stage === 'overview'}
	<Overview overview={data.overview} mayCreateToken={data.mayWriteTokens} />
{:else}
	<PageShell>
		<PageHeader title={m.nav_overview()} />
		<p>{m.requests_none_yet()}</p>
	</PageShell>
{/if}
