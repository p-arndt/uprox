<script lang="ts">
	import type { Snippet } from 'svelte';
	import { flip } from 'svelte/animate';
	import { prefersReducedMotion } from 'svelte/motion';
	import { isRest, type Selection } from './usage-cells';

	// A click shows this row alone on the whole page. Pointing at it only lights up its bars.
	let {
		title,
		by,
		rows,
		mark,
		legend,
		selection = $bindable(),
		onHover
	}: {
		title: string;
		by: Selection['by'];
		rows: {
			key: string;
			name: string;
			note: string;
			value: string;
			share: number;
			colour: string;
		}[];
		mark: Snippet<[string]>;
		/** whether the chart is split by these rows, so that their colours explain it */
		legend: boolean;
		selection: Selection | null;
		onHover: (selection: Selection | null) => void;
	} = $props();

	const largest = $derived(Math.max(...rows.map((row) => row.share)) || 1);
	const pinned = (key: string) => selection?.by === by && selection.key === key;
</script>

<section aria-label={title}>
	<h2 class="mb-2 text-lg font-semibold tracking-tight">{title}</h2>
	<ul class="-mx-2.5">
		{#each rows as row (row.key)}
			<li animate:flip={{ duration: prefersReducedMotion.current ? 0 : 300 }}>
				<button
					type="button"
					disabled={isRest(row.key)}
					aria-pressed={pinned(row.key)}
					onclick={() => (selection = pinned(row.key) ? null : { by, key: row.key })}
					onpointerenter={(event) => {
						if (event.pointerType === 'mouse') onHover({ by, key: row.key });
					}}
					onpointerleave={() => onHover(null)}
					class="flex w-full items-center gap-3.5 rounded-xl p-2.5 text-left {pinned(row.key)
						? 'bg-muted'
						: 'enabled:hover:bg-muted/60'} {row.share ? '' : 'opacity-50'}"
				>
					{@render mark(row.key)}
					<span class="min-w-0 flex-1">
						<span class="block truncate text-base font-medium">{row.name}</span>
						<span class="block truncate text-muted-foreground">{row.note}</span>
					</span>
					<span
						class="h-1.5 w-20 rounded-full bg-border max-sm:hidden lg:max-xl:hidden"
						aria-hidden="true"
					>
						<span
							class="block h-full rounded-full {legend ? '' : 'bg-edge'}"
							style:width="{(row.share / largest) * 100}%"
							style:background={legend ? row.colour : null}
						></span>
					</span>
					<span class="w-24 text-right tabular-nums">
						<span class="block text-lg font-semibold tracking-tight">{row.value}</span>
						<span class="block text-muted-foreground">{Math.round(row.share * 100)}%</span>
					</span>
				</button>
			</li>
		{/each}
	</ul>
</section>
