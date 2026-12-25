<script lang="ts">
	import { resolve } from '$app/paths';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import UsageExportMenu from '#lib/features/usage/components/usage-export-menu.svelte';
	import UsageWorkbench from '#lib/features/usage/components/usage-workbench.svelte';
	import { createUsageView } from '#lib/features/usage/view.svelte.ts';

	let { data } = $props();

	const view = createUsageView({ data: () => data, basePath: () => resolve('/app/usage') });
</script>

<svelte:head><title>{m.usage_page_title()}</title></svelte:head>

<PageShell>
	<div class="grid grid-cols-[minmax(0,1fr)] gap-4">
		<PageHeader title={m.nav_usage()}>
			{#snippet action()}
				<UsageExportMenu {view} exportPath={resolve('/app/usage/export')} />
			{/snippet}
		</PageHeader>
		<UsageWorkbench
			analysis={data}
			{view}
			requestScope={{}}
			budgets={data.budgets}
			budgetThreshold={data.budgetThreshold}
		/>
	</div>
</PageShell>
