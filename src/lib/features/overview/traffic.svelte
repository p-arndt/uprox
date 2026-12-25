<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { resolve } from '$app/paths';
	import X from '@lucide/svelte/icons/x';
	import { BRAND_LABELS, brandOf } from '#lib/components/brand/model-brand.ts';
	import { byBrand, modelColours } from '#lib/components/brand/model-colours.ts';
	import ModelMark from '#lib/components/brand/model-mark.svelte';
	import { projectColours, projectFill } from '#lib/components/brand/project-colours.ts';
	import ProjectMark from '#lib/components/brand/project-mark.svelte';
	import QuietChoice from '#lib/components/form/quiet-choice.svelte';
	import { OTHERS_COLOR } from '#lib/features/usage/colors.ts';
	import { formatCount } from '#lib/format.ts';
	import MonthBudget from './month-budget.svelte';
	import type { OverviewFigures } from './overview.server';
	import Ranking from './ranking.svelte';
	import SplitChart, { type Part } from './split-chart.svelte';
	import {
		before,
		isRest,
		METRICS,
		only,
		overviewRange,
		perBucket,
		total,
		type Entry,
		type Metric,
		type Second,
		type Selection
	} from './usage-cells';

	// A click on a model or project limits the whole page to it. Pointing at one only lights
	// up its bars, and only where the bars are split that way, so nothing changes in passing.
	let {
		figures,
		second,
		selection = $bindable()
	}: {
		figures: OverviewFigures;
		second: Second;
		selection: Selection | null;
	} = $props();

	const usage = $derived(figures.usage);
	const range = $derived(overviewRange(usage.range));
	const dates = $derived(
		Array.from(
			{ length: range.points },
			(_, i) => new Date(Date.parse(usage.start) + i * range.stepMs)
		)
	);

	let metric = $state<Metric>('Spend');
	let split = $state<Selection['by']>('model');
	let hovered = $state.raw<Selection | null>(null);

	const secondName = $derived(
		second === 'project' ? m.overview_split_project() : m.overview_split_token()
	);
	const splits = $derived([
		{ value: 'model', label: m.overview_split_model() },
		{ value: 'second', label: secondName }
	] as const);

	const labels = $derived({
		model: new Map(usage.models.map(({ key, label }) => [key, label])),
		second: new Map(usage.seconds.map(({ key, label }) => [key, label]))
	});
	const nameOf = (s: Selection) => labels[s.by].get(s.key) ?? s.key;

	const named = (entries: Entry[]) => entries.filter(({ key }) => !isRest(key));
	const ofModels = $derived(modelColours(named(usage.models).map(({ key }) => key)));
	const ofSeconds = $derived(projectColours(named(usage.seconds).map(({ label }) => label)));
	const colourOf = $derived((by: Selection['by'], { key, label }: Entry): string => {
		if (by === 'model') return ofModels.get(key) ?? OTHERS_COLOR;
		const colour = isRest(key) ? undefined : ofSeconds.get(label);
		return colour ? projectFill(colour) : OTHERS_COLOR;
	});

	/** The part of the bars that is lit. */
	const lit = $derived([hovered, selection].find((s) => s?.by === split) ?? null);
	/** A list keeps all its own rows, to change the choice; everything else follows the choice. */
	const chosen = $derived((by: Selection['by']) =>
		only(usage.cells, selection?.by === by ? null : selection)
	);

	const totals = $derived.by(() => {
		const cells = only(chosen(split), lit);
		return Object.fromEntries(
			METRICS.map((of) => [
				of,
				{
					whole: perBucket(usage.cells, of, range.points),
					shown: perBucket(cells, of, range.points),
					before: before(cells, of)
				}
			])
		) as Record<Metric, { whole: number[]; shown: number[]; before: number }>;
	});

	const money = (value: number) =>
		value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

	const rank = $derived((by: Selection['by'], entries: Entry[]) => {
		const cells = chosen(by);
		const sum = (key: string | null, of: Metric) =>
			total(perBucket(only(cells, key === null ? null : { by, key }), of, range.points));
		const all = sum(null, metric) || 1;
		const other = metric === 'Requests' ? 'Spend' : 'Requests';
		return entries
			.map((entry) => {
				const value = sum(entry.key, metric);
				const aside = sum(entry.key, other);
				return {
					key: entry.key,
					name: entry.label,
					note:
						by === 'model' && BRAND_LABELS[brandOf(entry.key)]
							? BRAND_LABELS[brandOf(entry.key)]!
							: other === 'Spend'
								? m.overview_spent({ amount: money(aside) })
								: m.overview_requests_note({ count: aside, shown: formatCount(aside) }),
					colour: colourOf(by, entry),
					sum: value,
					value: metric === 'Spend' ? money(value) : formatCount(value),
					share: value / all
				};
			})
			.sort((a, b) => b.sum - a.sum);
	});
	const lists = $derived({
		model: rank('model', usage.models),
		second: rank('second', usage.seconds)
	});

	/** In a fixed order, unlike the lists: bars that change places cannot be compared. */
	const inOrder = $derived({
		model: usage.models.toSorted(
			(a, b) => Number(isRest(a.key)) - Number(isRest(b.key)) || byBrand(a.key, b.key)
		),
		second: usage.seconds.toSorted(
			(a, b) => Number(isRest(a.key)) - Number(isRest(b.key)) || a.label.localeCompare(b.label)
		)
	});
	const parts = $derived.by(() => {
		const cells = chosen(split);
		return inOrder[split].map((entry): Part => ({
			key: entry.key,
			name: entry.label,
			colour: colourOf(split, entry),
			values: perBucket(only(cells, { by: split, key: entry.key }), metric, range.points)
		}));
	});

	function pin(key: string) {
		selection = selection?.by === split && selection.key === key ? null : { by: split, key };
	}

	const detailHref = (s: Selection) =>
		s.by === 'model'
			? `${resolve('/app/models')}?model=${encodeURIComponent(s.key)}`
			: second === 'project'
				? resolve('/app/projects/[id]', { id: s.key })
				: resolve('/app/tokens/[id]', { id: s.key });
</script>

{#snippet sign(by: Selection['by'], key: string, size: string)}
	{#if by === 'model'}
		<ModelMark model={isRest(key) ? null : key} class={size} />
	{:else if isRest(key)}
		<ModelMark model={null} class={size} />
	{:else}
		{const label = $derived(labels.second.get(key) ?? key)}
		<ProjectMark name={label} colour={ofSeconds.get(label)} class={size} />
	{/if}
{/snippet}

{#snippet about()}
	{#each [selection?.by === split ? null : selection, lit] as s, i (i)}
		{#if s}
			<span class="flex min-w-0 items-center gap-2">
				{@render sign(s.by, s.key, 'size-5')}
				{#if s === selection}
					<!-- eslint-disable svelte/no-navigation-without-resolve -- detailHref resolves -->
					<a
						href={detailHref(s)}
						class="truncate font-medium text-primary underline-offset-4 hover:underline"
					>
						{nameOf(s)}
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				{:else}
					<span class="truncate">{nameOf(s)}</span>
				{/if}
			</span>
		{/if}
	{/each}
{/snippet}

{#snippet aside()}<MonthBudget month={figures.month} />{/snippet}

<SplitChart
	bind:metric
	{totals}
	period={m.overview_period_last({ range: range.label() })}
	comparison={metric === 'Failed'
		? m.overview_including_refused()
		: m.overview_compared_with({ range: range.label() })}
	about={lit || selection ? about : null}
	others={inOrder[split === 'model' ? 'second' : 'model'].map(({ label }) => label)}
	pinned={selection?.by === split ? selection.key : null}
	{dates}
	{parts}
	focus={lit?.key ?? null}
	{isRest}
	{aside}
	onFocus={(key) => (hovered = key === null ? null : { by: split, key })}
	onPin={pin}
>
	{#snippet mark(key)}{@render sign(split, key, 'size-5')}{/snippet}
	{#snippet controls()}
		<div class="flex items-center justify-between gap-3">
			<QuietChoice
				label={m.overview_split_by()}
				value={split}
				options={splits}
				onchange={(by) => (split = by)}
			/>
			{#if selection}
				<button
					type="button"
					onclick={() => (selection = null)}
					class="flex h-8 min-w-0 items-center gap-2 rounded-lg border px-2.5 font-medium hover:bg-muted pointer-coarse:h-11"
				>
					<span class="truncate">
						<span class="text-muted-foreground max-sm:hidden">{m.overview_showing_only()}</span>
						{nameOf(selection)}
					</span>
					<X class="size-4 shrink-0" aria-label={m.overview_show_everything()} />
				</button>
			{/if}
		</div>
	{/snippet}
</SplitChart>

{#snippet list(title: string, by: Selection['by'])}
	{#snippet mark(key: string)}{@render sign(by, key, 'size-11')}{/snippet}
	<Ranking
		{title}
		{by}
		rows={lists[by]}
		legend={split === by}
		bind:selection
		onHover={(s) => (hovered = s)}
		{mark}
	/>
{/snippet}

{#if usage.models.length}
	<div class="mt-9 grid gap-x-14 gap-y-9 lg:grid-cols-2">
		{@render list(m.overview_list_models(), 'model')}
		{@render list(
			second === 'project' ? m.overview_list_projects() : m.overview_list_tokens(),
			'second'
		)}
	</div>
{:else}
	<p class="mt-9 text-muted-foreground">
		{m.overview_no_requests_period({ range: range.label() })}
	</p>
{/if}
