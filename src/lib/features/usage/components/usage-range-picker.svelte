<script lang="ts">
	import { tick } from 'svelte';
	import { parseDate, today, type DateValue } from '@internationalized/date';
	import type { ResolvedPathname } from '$app/types';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import { RangeCalendar } from '#lib/components/ui/range-calendar/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { formatDayRange, windowDays } from '#lib/features/usage/date-range.ts';
	import type { UsageUrlOverrides } from '#lib/features/usage/url.ts';
	import Calendar from '@lucide/svelte/icons/calendar';
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';

	let {
		ranges,
		range,
		hrefWith,
		customFrom,
		customTo,
		window,
		onApplyCustom
	}: {
		ranges: readonly { key: string; label: string }[];
		range: string;
		hrefWith: (overrides: UsageUrlOverrides) => ResolvedPathname;
		customFrom: string | null;
		customTo: string | null;
		/** what the range covers, as ISO instants with an exclusive end */
		window: { start: string; end: string };
		onApplyCustom: (from: string, to: string) => void;
	} = $props();

	type DateRange = { start: DateValue | undefined; end: DateValue | undefined };

	/** The first preset of each kind: single days, rolling windows, calendar periods. */
	const NEW_GROUP = ['7d', 'this-month'];

	let open = $state(false);
	// Where the calendar has no room beside the presets, it takes their place.
	let choosingDates = $state(false);
	let value = $state<DateRange>({ start: undefined, end: undefined });
	let placeholder = $state<DateValue>();

	const isCustom = $derived(range === 'custom');
	const label = $derived(
		isCustom && customFrom && customTo
			? formatDayRange(customFrom, customTo)
			: (ranges.find((r) => r.key === range)?.label ?? range)
	);

	// The calendar shows what the chosen range covers, so a preset explains itself.
	function onOpenChange(next: boolean) {
		if (!next) return;
		choosingDates = false;
		const [start, end] = windowDays(window.start, window.end).map((d) =>
			parseDate(d.toISOString().slice(0, 10))
		);
		value = { start, end };
		// The calendar turns to the first day by itself; the last one is closer to today.
		void tick().then(() => (placeholder = end));
	}

	function onPick(picked: DateRange) {
		if (!open || !picked.start || !picked.end) return;
		open = false;
		onApplyCustom(picked.start.toString(), picked.end.toString());
	}

	const ITEM =
		'flex min-h-8 w-full items-center justify-between gap-2 rounded-md px-2 text-left hover:bg-accent pointer-coarse:min-h-11';
</script>

<Popover.Root bind:open {onOpenChange}>
	<Popover.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
				variant="outline"
				class="border-edge font-normal max-sm:w-full pointer-coarse:min-h-11"
			>
				<Calendar class="text-muted-foreground" />
				<span class="sr-only">{m.usage_range_label()}</span>
				<span class="max-sm:flex-1 max-sm:text-left">{label}</span>
				<ChevronDown class="text-muted-foreground" />
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content align="start" class="w-auto gap-0 p-0">
		<div class="flex">
			<ul class="p-1 max-sm:w-56 sm:w-44 {choosingDates ? 'max-sm:hidden' : ''}">
				{#each ranges as r (r.key)}
					{const current = $derived(r.key === range)}
					<li class={NEW_GROUP.includes(r.key) ? 'mt-1 border-t pt-1' : ''}>
						<!-- eslint-disable svelte/no-navigation-without-resolve -- hrefWith returns resolved paths -->
						<a
							href={hrefWith({ range: r.key })}
							data-sveltekit-reset={false}
							data-sveltekit-replacestate
							aria-current={current ? 'true' : undefined}
							onclick={() => (open = false)}
							class="{ITEM} {current ? 'font-medium' : ''}"
						>
							{r.label}
							{#if current}<Check class="size-4 shrink-0" aria-hidden="true" />{/if}
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					</li>
				{/each}
				<li class="mt-1 border-t pt-1 sm:hidden">
					<button type="button" class={ITEM} onclick={() => (choosingDates = true)}>
						{m.usage_custom_range()}
						{#if isCustom}<Check class="size-4 shrink-0" aria-hidden="true" />{/if}
					</button>
				</li>
			</ul>
			<div class="sm:border-l {choosingDates ? '' : 'max-sm:hidden'}">
				<RangeCalendar
					bind:value
					bind:placeholder
					onValueChange={onPick}
					maxValue={today('UTC')}
					weekStartsOn={1}
					class="[--accent:color-mix(in_oklab,var(--primary)_18%,transparent)]"
				/>
				<div class="px-2 pb-2 sm:hidden">
					<Button variant="ghost" size="sm" onclick={() => (choosingDates = false)}>
						{m.usage_back()}
					</Button>
				</div>
			</div>
		</div>
		<p class="border-t px-3 py-2 text-xs text-muted-foreground">
			<span class={choosingDates ? '' : 'max-sm:hidden'}>{m.usage_pick_days()}</span>
			{m.usage_days_utc()}
		</p>
	</Popover.Content>
</Popover.Root>
