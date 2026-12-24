<script lang="ts">
	import { parseDate, type DateValue } from '@internationalized/date';
	import type { ResolvedPathname } from '$app/types';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Popover from '$lib/components/ui/popover/index.js';
	import { RangeCalendar } from '$lib/components/ui/range-calendar/index.js';
	import { formatDayRange } from '$lib/features/usage/date-range';
	import type { UsageUrlOverrides } from '$lib/features/usage/url';
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';

	let {
		ranges,
		range,
		hrefWith,
		customFrom,
		customTo,
		onApplyCustom
	}: {
		ranges: readonly { key: string; label: string }[];
		range: string;
		hrefWith: (overrides: UsageUrlOverrides) => ResolvedPathname;
		customFrom: string | null;
		customTo: string | null;
		onApplyCustom: (from: string, to: string) => void;
	} = $props();

	type DateRange = { start: DateValue | undefined; end: DateValue | undefined };

	let open = $state(false);
	let choosingDates = $state(false);
	let value = $state<DateRange>({ start: undefined, end: undefined });

	const isCustom = $derived(range === 'custom');
	const label = $derived(
		isCustom && customFrom && customTo
			? formatDayRange(customFrom, customTo)
			: (ranges.find((r) => r.key === range)?.label ?? range)
	);

	// Starts from the applied range each time, not from an edit that was abandoned.
	function onOpenChange(next: boolean) {
		if (!next) return;
		choosingDates = false;
		value = {
			start: customFrom ? parseDate(customFrom) : undefined,
			end: customTo ? parseDate(customTo) : undefined
		};
	}

	function apply() {
		if (!value.start || !value.end) return;
		onApplyCustom(value.start.toString(), value.end.toString());
		open = false;
	}

	const ITEM =
		'flex min-h-8 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-accent pointer-coarse:min-h-11';
</script>

<Popover.Root bind:open {onOpenChange}>
	<Popover.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
				variant="outline"
				class="justify-between border-edge font-normal pointer-coarse:min-h-11"
			>
				<span class="sr-only">Range:</span>
				{label}
				<ChevronDown class="text-muted-foreground" />
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content align="start" class="w-auto gap-0 p-0">
		{#if choosingDates}
			<RangeCalendar bind:value />
			<div class="flex justify-between gap-2 border-t p-2">
				<Button variant="ghost" size="sm" onclick={() => (choosingDates = false)}>Back</Button>
				<Button size="sm" disabled={!value.start || !value.end} onclick={apply}>Apply</Button>
			</div>
		{:else}
			<ul class="w-56 p-1">
				{#each ranges as r (r.key)}
					{@const current = r.key === range}
					<li>
						<!-- eslint-disable svelte/no-navigation-without-resolve -- hrefWith returns resolved paths -->
						<a
							href={hrefWith({ range: r.key })}
							data-sveltekit-noscroll
							data-sveltekit-keepfocus
							data-sveltekit-replacestate
							aria-current={current ? 'true' : undefined}
							onclick={() => (open = false)}
							class={ITEM}
						>
							<Check class="size-4 shrink-0 {current ? '' : 'invisible'}" aria-hidden="true" />
							{r.label}
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					</li>
				{/each}
				<li class="mt-1 border-t pt-1">
					<button type="button" class={ITEM} onclick={() => (choosingDates = true)}>
						<Check class="size-4 shrink-0 {isCustom ? '' : 'invisible'}" aria-hidden="true" />
						Custom range…
					</button>
				</li>
			</ul>
		{/if}
		<p class="border-t px-3 py-2 text-xs text-muted-foreground">Days are UTC.</p>
	</Popover.Content>
</Popover.Root>
