<script lang="ts">
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { setParams } from '#lib/features/shell/url-params.ts';
	import TokenCreateDialog from '#lib/features/tokens/token-create-dialog.svelte';
	import TokenTable from '#lib/features/tokens/token-table.svelte';

	let { data } = $props();

	const mayCreate = $derived(data.projects.length > 0);
	const creating = $derived(mayCreate && page.url.searchParams.has('new'));
	const openForm = () => setParams({ new: '1' });
</script>

<svelte:head><title>{m.tokens_title()}</title></svelte:head>

<PageShell>
	<PageHeader title={m.nav_tokens()}>
		{#snippet action()}
			{#if mayCreate && data.tokens.length > 0}
				<Button onclick={openForm}>{m.nav_new_token()}</Button>
			{/if}
		{/snippet}
	</PageHeader>
	<TokenTable
		tokens={data.tokens}
		projects={data.projects}
		defaults={data.defaults}
		onnew={mayCreate ? openForm : undefined}
	/>
</PageShell>

<TokenCreateDialog
	open={creating}
	projects={data.projects}
	defaults={{ ...data.defaults, projectId: page.url.searchParams.get('project') }}
	onclose={() => setParams({ new: null })}
/>
