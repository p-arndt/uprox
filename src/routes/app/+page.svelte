<script lang="ts">
	import { untrack } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import PageHeader from '$lib/components/layout/page-header.svelte';
	import PageShell from '$lib/components/layout/page-shell.svelte';
	import type { FirstRunData } from '$lib/features/overview/first-run.server';
	import FirstRun from '$lib/features/overview/first-run.svelte';
	import Overview from '$lib/features/overview/overview.svelte';

	let { data } = $props();

	// The setup shows the secret of a new token. A reload of the data that finds the first
	// request must not replace it; only going somewhere does.
	let setup = $state.raw<FirstRunData | null>(untrack(() => data.setup ?? null));
	$effect.pre(() => {
		if (data.setup) setup = data.setup;
	});
	afterNavigate(() => (setup = data.setup ?? null));
</script>

<svelte:head>
	<title>{setup ? 'Send your first request' : 'Overview'} · uprox</title>
</svelte:head>

{#if setup}
	<FirstRun data={setup} />
{:else if data.stage === 'overview'}
	<Overview
		overview={data.overview}
		showProjects={data.showProjects}
		mayCreateToken={data.mayWriteTokens}
	/>
{:else}
	<PageShell>
		<PageHeader title="Overview" />
		<p>No requests yet. They appear here once an app sends one.</p>
	</PageShell>
{/if}
