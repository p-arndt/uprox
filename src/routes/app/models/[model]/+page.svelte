<script lang="ts">
	import { resolve } from '$app/paths';
	import { toast } from 'svelte-sonner';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import ConfirmAction from '#lib/components/form/confirm-action.svelte';
	import PriceForm from '#lib/features/models/components/price-form.svelte';
	import { formatContextWindow } from '#lib/features/models/context-windows.ts';
	import { formatCount, formatUsd } from '#lib/format.ts';
	import { can } from '#lib/permissions.ts';
	import { longThresholdLabel } from '#lib/features/pricing/pricing.ts';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Pencil from '@lucide/svelte/icons/pencil';

	let { data, form } = $props();

	const m = $derived(data.model);
	const canManage = $derived(can(data.actor, 'pricing:manage'));
	let editing = $state(false);
	$effect(() => {
		if (data.editRequested && canManage) editing = true;
	});

	// Revert and remove report through the page's `form`; saves report from their
	// own enhance callback, so they never reach this effect.
	$effect(() => {
		if (form?.action !== 'delete') return;
		if (form.success) toast.success('Custom price removed');
		else if (form.message) toast.error(form.message);
	});

	const str = (v: number | null) => (v != null ? String(v) : '');
	const values = $derived({
		inputPerMtok: str(m.inputPerMtok),
		outputPerMtok: str(m.outputPerMtok),
		cacheReadPerMtok: str(m.cacheReadPerMtok),
		cacheWritePerMtok: str(m.cacheWritePerMtok),
		longInputPerMtok: str(m.longInputPerMtok),
		longOutputPerMtok: str(m.longOutputPerMtok),
		longCacheReadPerMtok: str(m.longCacheReadPerMtok),
		longCacheWritePerMtok: str(m.longCacheWritePerMtok),
		longMinPromptTokens: str(m.longMinPromptTokens)
	});

	const isOverride = $derived(m.source === 'custom');
	// a revert restores the platform default; with none, the model itself is removed
	const hasDefault = $derived(m.defaultInputPerMtok !== null);

	type Rate = {
		label: string;
		value: number | null;
		fallback: string;
		defaultValue: number | null;
	};
	const standard: Rate[] = $derived([
		{ label: 'Input', value: m.inputPerMtok, fallback: '—', defaultValue: m.defaultInputPerMtok },
		{
			label: 'Output',
			value: m.outputPerMtok,
			fallback: '—',
			defaultValue: m.defaultOutputPerMtok
		},
		{
			label: 'Cache read',
			value: m.cacheReadPerMtok,
			fallback: 'auto · 0.1× input',
			defaultValue: m.defaultCacheReadPerMtok
		},
		{
			label: 'Cache write',
			value: m.cacheWritePerMtok,
			fallback: 'auto · 1.25× input',
			defaultValue: m.defaultCacheWritePerMtok
		}
	]);
	const long: Rate[] = $derived([
		{
			label: 'Input',
			value: m.longInputPerMtok,
			fallback: '—',
			defaultValue: m.defaultLongInputPerMtok
		},
		{
			label: 'Output',
			value: m.longOutputPerMtok,
			fallback: '—',
			defaultValue: m.defaultLongOutputPerMtok
		},
		{
			label: 'Cache read',
			value: m.longCacheReadPerMtok,
			fallback: 'auto',
			defaultValue: m.defaultLongCacheReadPerMtok
		},
		{
			label: 'Cache write',
			value: m.longCacheWritePerMtok,
			fallback: 'auto',
			defaultValue: m.defaultLongCacheWritePerMtok
		}
	]);
	const hasLong = $derived(m.longInputPerMtok !== null);
</script>

{#snippet rateRows(rates: Rate[])}
	<Table.Body>
		{#each rates as r (r.label)}
			<Table.Row class="hover:bg-transparent">
				<Table.Cell class="text-muted-foreground">{r.label}</Table.Cell>
				<Table.Cell data-numeric class="mono-data">
					{#if r.value !== null}
						{formatUsd(r.value)}
					{:else}
						<span class="text-muted-foreground">{r.fallback}</span>
					{/if}
				</Table.Cell>
				<Table.Cell data-numeric class="mono-data text-muted-foreground">
					{#if isOverride && r.defaultValue !== null && r.defaultValue !== r.value}
						<span class="line-through">{formatUsd(r.defaultValue)}</span>
					{:else if isOverride && r.defaultValue !== null}
						same
					{:else}
						—
					{/if}
				</Table.Cell>
			</Table.Row>
		{/each}
	</Table.Body>
{/snippet}

<PageShell width="default">
	<PageHeader title={m.model}>
		{#snippet description()}
			{m.providerLabel} ·
			{#if m.hasKey}
				<span class="text-foreground">key configured</span>
			{:else}
				<span>no key</span>
			{/if}
		{/snippet}
		{#snippet meta()}
			Context {formatContextWindow(m.contextWindow)} · {formatCount(m.requests)} requests · {formatUsd(
				m.spend
			)} this month
		{/snippet}
		{#snippet action()}
			<Button
				variant="outline"
				class="rounded-lg"
				href={`${resolve('/app/playground')}?model=${encodeURIComponent(m.model)}`}
			>
				Open in playground
			</Button>
		{/snippet}
	</PageHeader>

	<section class="rounded-2xl border bg-card p-5">
		<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
			<div class="flex items-center gap-2">
				<h2 class="text-sm font-medium">Price per 1M tokens</h2>
				{#if isOverride}
					<span class="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
						<span class="size-1.5 rounded-full bg-brand-strong" aria-hidden="true"></span>
						Custom price
					</span>
				{:else}
					<span class="text-xs text-muted-foreground">Platform default</span>
				{/if}
			</div>
			{#if canManage && !editing}
				<div class="flex items-center gap-1">
					<Button variant="outline" size="sm" class="rounded-lg" onclick={() => (editing = true)}>
						<Pencil class="size-3.5" />
						{isOverride ? 'Edit price' : 'Override default'}
					</Button>
					{#if isOverride && m.id}
						<ConfirmAction
							action="?/delete"
							title={hasDefault ? 'Revert to platform default?' : 'Remove this model?'}
							description={hasDefault
								? 'Your custom price is discarded and the platform default is restored.'
								: 'The custom price is deleted. Requests for this model may be rejected until a price exists.'}
							actionLabel={hasDefault ? 'Revert' : 'Remove'}
						>
							{#snippet trigger({ props })}
								<Button
									{...props}
									variant="ghost"
									size="sm"
									class="rounded-lg text-muted-foreground hover:text-destructive"
								>
									{#if hasDefault}
										<RotateCcw class="size-3.5" />
										Revert to default
									{:else}
										<Trash2 class="size-3.5" />
										Remove
									{/if}
								</Button>
							{/snippet}
							{#snippet fields()}
								<input type="hidden" name="id" value={m.id ?? ''} />
							{/snippet}
						</ConfirmAction>
					{/if}
				</div>
			{/if}
		</div>

		{#if editing}
			{#key `${m.model}-${m.source}`}
				<PriceForm
					action={isOverride && m.id ? '?/update' : '?/create'}
					model={m.model}
					provider={m.provider ?? ''}
					id={m.id}
					{values}
					onsaved={() => (editing = false)}
					oncancel={() => (editing = false)}
				/>
			{/key}
		{:else}
			<div class="data-table">
				<Table.Root>
					<Table.Header>
						<Table.Row class="hover:bg-transparent">
							<Table.Head>Standard</Table.Head>
							<Table.Head data-numeric>Price</Table.Head>
							<Table.Head data-numeric>Platform default</Table.Head>
						</Table.Row>
					</Table.Header>
					{@render rateRows(standard)}
				</Table.Root>
			</div>

			<div class="mt-5 data-table">
				<Table.Root>
					<Table.Header>
						<Table.Row class="hover:bg-transparent">
							<Table.Head>Long context</Table.Head>
							<Table.Head data-numeric>Price</Table.Head>
							<Table.Head data-numeric>Platform default</Table.Head>
						</Table.Row>
					</Table.Header>
					{#if hasLong}
						{@render rateRows(long)}
					{/if}
				</Table.Root>
				{#if hasLong}
					<p class="px-3 py-3 text-sm text-muted-foreground">
						Bills the whole request once its prompt reaches {longThresholdLabel(
							m.longMinPromptTokens
						)} tokens.
					</p>
				{:else}
					<p class="px-3 py-3 text-sm text-muted-foreground">
						A single rate card: every request bills the standard prices, whatever its size.
					</p>
				{/if}
			</div>
		{/if}
	</section>

	<section class="space-y-3">
		<h2 class="text-sm font-medium">Projects using this model this month</h2>
		{#if data.projects.length === 0}
			<p class="rounded-2xl border bg-card p-5 text-sm text-muted-foreground">
				No project sent traffic to this model in this period.
			</p>
		{:else}
			<div class="data-table">
				<Table.Root>
					<Table.Header>
						<Table.Row>
							<Table.Head>Project</Table.Head>
							<Table.Head data-numeric>Requests</Table.Head>
							<Table.Head data-numeric>Spend this month</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each data.projects as p (p.projectId ?? 'none')}
							<Table.Row>
								<Table.Cell>
									{#if p.projectId}
										<a
											href={resolve('/app/projects/[id]', { id: p.projectId })}
											class="font-medium hover:underline"
										>
											{p.projectName ?? 'Unnamed project'}
										</a>
									{:else}
										<span class="text-muted-foreground">Unassigned</span>
									{/if}
								</Table.Cell>
								<Table.Cell data-numeric>{formatCount(p.requests)}</Table.Cell>
								<Table.Cell data-numeric class="mono-data">{formatUsd(p.spend)}</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
		{/if}
	</section>
</PageShell>
