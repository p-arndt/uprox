<script lang="ts">
	import LoadMore from '#lib/components/data/load-more.svelte';
	import StatLine from '#lib/components/data/stat-line.svelte';
	import UsageBar from '#lib/components/data/usage-bar.svelte';
	import SearchInput from '#lib/components/form/search-input.svelte';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import Section from '#lib/components/layout/section.svelte';
	import AppShell from '#lib/components/shell/app-shell.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { formatUsd } from '#lib/format.ts';
	import TrendChart from '#lib/components/data/trend-chart.svelte';
	import { ALL_PERMISSIONS, SPEND } from './sample';
	import TokenTable from './token-table.svelte';

	// 'viewer' shows the reduced navigation, 'down' the unreachable gateway.
	let { view }: { view: string } = $props();
</script>

<AppShell
	user={{ name: 'Anna Berger', email: 'anna@example.com' }}
	permissions={view === 'viewer' ? ALL_PERMISSIONS.slice(0, 3) : ALL_PERMISSIONS}
	showTeams={view !== 'viewer'}
	organizationName="Nordlicht Logistik"
	gateway={view === 'down' ? 'unavailable' : 'ok'}
	pathname="/app/tokens"
>
	<PageShell>
		<PageHeader title="Tokens">
			{#snippet action()}<Button>New token</Button>{/snippet}
		</PageHeader>
		<StatLine
			stats={[
				{ label: 'Spend this month', value: '$1,284.60', note: 'of $2,000.00', change: 12.4 },
				{ label: 'Requests', value: '89,613', change: 3.1 },
				{ label: 'Failed', value: '0.4%', change: null },
				{ label: 'Median latency', value: '1.82s' }
			]}
		/>
		<TrendChart label="Spend per day" points={SPEND} format={formatUsd} />
		<div>
			<div class="mb-3"><SearchInput label="Search tokens" /></div>
			<TokenTable />
			<LoadMore shown={5} hasMore unit={['token', 'tokens']} onLoad={() => {}} />
		</div>
		<Section title="Organization budget">
			<div class="max-w-xl"><UsageBar label="Monthly budget" used={1284.6} limit={2000} /></div>
		</Section>
	</PageShell>
</AppShell>
