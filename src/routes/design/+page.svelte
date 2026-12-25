<script lang="ts">
	import { mode, toggleMode } from 'mode-watcher';
	import { toast } from 'svelte-sonner';
	import CodeBlock from '#lib/components/data/code-block.svelte';
	import CopyField from '#lib/components/data/copy-field.svelte';
	import Count from '#lib/components/data/count.svelte';
	import DefinitionList from '#lib/components/data/definition-list.svelte';
	import Definition from '#lib/components/data/definition.svelte';
	import Delta from '#lib/components/data/delta.svelte';
	import LoadMore from '#lib/components/data/load-more.svelte';
	import Money from '#lib/components/data/money.svelte';
	import Pagination from '#lib/components/data/pagination.svelte';
	import RelativeTime from '#lib/components/data/relative-time.svelte';
	import SkeletonLines from '#lib/components/data/skeleton-lines.svelte';
	import TrendBars from '#lib/components/data/trend-bars.svelte';
	import StatLine from '#lib/components/data/stat-line.svelte';
	import StatusMark from '#lib/components/data/status-mark.svelte';
	import TrendChart from '#lib/components/data/trend-chart.svelte';
	import UsageBar from '#lib/components/data/usage-bar.svelte';
	import Notice from '#lib/components/layout/notice.svelte';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import PageState from '#lib/components/layout/page-state.svelte';
	import Section from '#lib/components/layout/section.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import FormsDemo from './forms-demo.svelte';
	import { formatUsd } from '#lib/format.ts';
	import { SAMPLES, SPEND } from './sample';
	import ShellDemo from './shell-demo.svelte';
	import TokenTable from './token-table.svelte';

	let { data } = $props();

	const STATS = [
		{
			label: 'Spend this month',
			value: '$1,284.60',
			note: 'of $2,000.00',
			change: 31.2,
			changeTone: 'cost' as const
		},
		{ label: 'Requests', value: '89,613', change: -3.1 },
		{ label: 'Failed', value: '0.4%', change: null }
	];
	const inThreeDays = new Date(Date.now() + 3.2 * 86_400_000);
</script>

<svelte:head><title>Design gallery, uprox</title></svelte:head>

{#if data.shell}
	<ShellDemo view={data.shell} />
{:else}
	<main class="px-4 py-8 sm:px-10">
		<PageShell>
			<PageHeader
				title="checkout-api"
				back={{ href: '/design?shell=owner', label: 'Shell demo' }}
				description="Every primitive in every state. The rules are in docs/DESIGN.md."
			>
				{#snippet meta()}
					<StatusMark status="normal" label="Active" />
					<span>Created <RelativeTime value={new Date(Date.now() - 9e8)} /></span>
				{/snippet}
				{#snippet action()}
					<Button variant="outline" onclick={toggleMode}>
						{mode.current === 'dark' ? 'Light' : 'Dark'}
					</Button>
					<Button onclick={() => toast('Token created')}>Show toast</Button>
				{/snippet}
			</PageHeader>

			<Section title="Stat line">
				<StatLine stats={STATS} />
				<div class="mt-8"><StatLine stats={STATS} loading /></div>
			</Section>

			<Section title="Trend chart">
				<TrendChart label="Spend per day" points={SPEND} format={formatUsd} />
			</Section>

			<Section title="Status marks">
				<div class="flex flex-wrap gap-x-8 gap-y-2">
					<StatusMark status="normal" label="Active" />
					<StatusMark status="attention" label="Expires in 3 days" />
					<StatusMark status="alarm" label="Over budget" />
					<StatusMark status="off" label="Revoked" />
					<StatusMark status="pending" label="Testing" />
					<StatusMark status="info" label="Good to know" />
				</div>
			</Section>

			<Section title="Notices">
				<div class="grid gap-3">
					<Notice title="Prices were last updated 9 days ago" />
					<Notice tone="attention" title="The organization budget is at 86%">
						Requests are refused with 402 once it is used up.
						{#snippet action()}<Button variant="outline" size="sm" class="border-edge">
								Raise budget
							</Button>{/snippet}
					</Notice>
					<Notice tone="alarm" title="The key of azure-eu was rejected">
						Requests to this connection fail. Enter a new key.
					</Notice>
				</div>
			</Section>

			<Section title="Table"><TokenTable /></Section>
			<Section title="Table, loading"><TokenTable rows={[]} loading /></Section>
			<Section title="Table, empty"><TokenTable rows={[]} /></Section>

			<Section title="Pagination and load more">
				<Pagination page={2} pageCount={14} href={(page) => `?page=${page}`} />
				<LoadMore shown={100} hasMore unit={['request', 'requests']} onLoad={() => {}} />
				<LoadMore
					shown={100}
					hasMore
					unit={['request', 'requests']}
					error="The next page did not load."
					onLoad={() => {}}
				/>
			</Section>

			<Section title="Usage bars" description="Over the limit, the gap marks where the limit was.">
				<div class="grid max-w-xl gap-6">
					<UsageBar label="Daily budget" used={18.2} limit={100} />
					<UsageBar label="Monthly budget" used={1720} limit={2000} />
					<UsageBar label="Project budget" used={312.18} limit={250} />
					<UsageBar label="Token budget" used={41.07} limit={null} />
				</div>
			</Section>

			<Section title="Definition list">
				<DefinitionList>
					<Definition term="Project">storefront</Definition>
					<Definition term="Monthly budget" note="Set by the project">
						<Money value={400} />
					</Definition>
					<Definition term="Expires"><RelativeTime value={inThreeDays} /></Definition>
					<Definition term="Last used"><RelativeTime value={null} /></Definition>
				</DefinitionList>
			</Section>

			<Section title="Figures">
				<div class="flex flex-wrap items-center gap-x-8 gap-y-2">
					<Money value={0.000483} />
					<Money value={1_284.6} />
					<Money value={128_460} format="compact" />
					<Money value={null} />
					<Count value={1_204_311} unit={['request', 'requests']} />
					<Count value={1_204_311} compact />
					<Delta value={31.2} tone="cost" />
					<Delta value={-4} />
					<Delta value={0} />
					<TrendBars values={[3, 5, 4, 8, 6, 9, 14, 11, 12, 18]} class="h-10 w-40 text-primary" />
				</div>
			</Section>

			<Section
				title="Series colours"
				description="Assign in this order. Always with a written legend."
			>
				<ul class="flex flex-wrap gap-x-6 gap-y-2">
					{#each ['1', '2', '3', '4', '5', '6', '7', '8', 'other'] as slot (slot)}
						<li class="flex items-center gap-2">
							<span class="h-6 w-10" style="background: var(--series-{slot})"></span>{slot}
						</li>
					{/each}
				</ul>
			</Section>

			<Section title="Copy fields and code">
				<div class="grid gap-5">
					<div class="grid max-w-xl gap-5">
						<CopyField label="Base URL" value="https://llm.example.com/v1" />
						<CopyField label="Token" value="uprx_example_not_a_real_token_l1IO0" secret />
					</div>
					<CodeBlock samples={SAMPLES} />
					<CodeBlock samples={SAMPLES.slice(2)} />
				</div>
			</Section>

			<FormsDemo />

			<Section title="Loading text"><SkeletonLines lines={4} /></Section>
			<Section title="Page states">
				<div class="grid gap-6">
					<PageState kind="error"><Button variant="outline">Try again</Button></PageState>
					<PageState kind="forbidden" />
					<PageState kind="gateway" />
					<PageState kind="not-found" />
				</div>
			</Section>
		</PageShell>
	</main>
{/if}
