<script lang="ts">
	import type { AuditVolume } from '#lib/server/audit-queries.ts';
	import { formatCount } from '#lib/format.ts';

	// Requests per time bucket. Plain DOM rather than an SVG chart, so the stacked
	// segments keep their 2px gap and the hit areas stay exact while dragging.
	// Denials and errors stack on top of the requests they belong to, in the
	// warning and destructive colours; the rest of the bar is plain requests.

	let {
		volume,
		zoomed = false,
		onZoom,
		onResetZoom
	}: {
		volume: AuditVolume;
		/** whether the list is showing a dragged-out window rather than a preset */
		zoomed?: boolean;
		onZoom: (from: Date, to: Date) => void;
		onResetZoom: () => void;
	} = $props();

	const buckets = $derived(volume.buckets);
	const count = $derived(buckets.length);
	const total = $derived(buckets.reduce((sum, b) => sum + b.requests, 0));
	const spanMs = $derived(volume.end - volume.start);

	// A round ceiling for the y-axis so the tallest bar never touches the top.
	const yMax = $derived.by(() => {
		const peak = Math.max(0, ...buckets.map((b) => b.requests));
		if (peak <= 0) return 1;
		const magnitude = 10 ** Math.floor(Math.log10(peak));
		return Math.ceil(peak / magnitude) * magnitude;
	});

	const pct = (v: number) => (v / yMax) * 100;

	const timeFormat = $derived(
		volume.stepMs >= 24 * 60 * 60 * 1000
			? { month: 'short', day: 'numeric' }
			: spanMs > 24 * 60 * 60 * 1000
				? { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }
				: { hour: '2-digit', minute: '2-digit' }
	) as Intl.DateTimeFormatOptions;
	const formatter = $derived(new Intl.DateTimeFormat('en-US', timeFormat));
	const label = (t: number) => formatter.format(new Date(t));

	const axisIndexes = $derived(count <= 1 ? [0] : [0, Math.floor((count - 1) / 2), count - 1]);

	let plot = $state<HTMLDivElement>();
	let hovered = $state<number | null>(null);
	let dragFrom = $state<number | null>(null);
	let dragTo = $state<number | null>(null);

	function indexAt(clientX: number): number {
		const rect = plot?.getBoundingClientRect();
		if (!rect || rect.width === 0 || count === 0) return 0;
		const i = Math.floor(((clientX - rect.left) / rect.width) * count);
		return Math.min(count - 1, Math.max(0, i));
	}

	function pointerDown(e: PointerEvent) {
		if (e.button !== 0 || count === 0) return;
		const i = indexAt(e.clientX);
		dragFrom = i;
		dragTo = i;
		plot?.setPointerCapture(e.pointerId);
	}

	function pointerMove(e: PointerEvent) {
		const i = indexAt(e.clientX);
		hovered = i;
		if (dragFrom !== null) dragTo = i;
	}

	function pointerUp() {
		if (dragFrom !== null && dragTo !== null && dragFrom !== dragTo && buckets.length) {
			const lo = Math.min(dragFrom, dragTo);
			const hi = Math.max(dragFrom, dragTo);
			const first = buckets[lo];
			const last = buckets[hi];
			if (first && last) onZoom(new Date(first.t), new Date(last.t + volume.stepMs));
		}
		dragFrom = null;
		dragTo = null;
	}

	const selection = $derived(
		dragFrom !== null && dragTo !== null && dragFrom !== dragTo
			? { lo: Math.min(dragFrom, dragTo), hi: Math.max(dragFrom, dragTo) }
			: null
	);

	const hoveredBucket = $derived(hovered !== null ? buckets[hovered] : undefined);
</script>

<section class="tile p-4" aria-label="Request volume">
	<div class="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
		<div class="flex items-baseline gap-2">
			<span class="mono-data text-lg">{formatCount(total)}</span>
			<span class="text-xs text-muted-foreground">requests in view</span>
		</div>
		<div class="flex items-center gap-3 text-xs text-muted-foreground">
			<span class="flex items-center gap-1.5">
				<span class="size-2 rounded-[2px] bg-foreground/25" aria-hidden="true"></span>Requests
			</span>
			<span class="flex items-center gap-1.5">
				<span class="size-2 rounded-[2px] bg-warning" aria-hidden="true"></span>Denied
			</span>
			<span class="flex items-center gap-1.5">
				<span class="size-2 rounded-[2px] bg-destructive" aria-hidden="true"></span>Errors
			</span>
		</div>
		<div class="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
			{#if zoomed}
				<span>Zoomed to a dragged range</span>
				<button
					type="button"
					class="rounded-md border px-2 py-1 text-foreground hover:bg-foreground/[0.05]"
					onclick={onResetZoom}
				>
					Reset zoom
				</button>
			{:else}
				<span>Drag across the bars to zoom</span>
			{/if}
		</div>
	</div>

	{#if count === 0 || total === 0}
		<div class="flex h-40 items-center justify-center text-sm text-muted-foreground">
			No requests in this window
		</div>
	{:else}
		<div class="flex gap-2">
			<div class="relative h-40 w-10 shrink-0">
				<span
					class="absolute top-0 right-0 -translate-y-1/2 mono-data text-[10px] text-muted-foreground"
				>
					{formatCount(yMax)}
				</span>
				<span
					class="absolute right-0 bottom-0 translate-y-1/2 mono-data text-[10px] text-muted-foreground"
				>
					0
				</span>
			</div>
			<div
				bind:this={plot}
				role="img"
				aria-label="{formatCount(total)} requests from {label(buckets[0]?.t ?? 0)} to {label(
					buckets.at(-1)?.t ?? 0
				)}, {formatCount(
					buckets.reduce((s, b) => s + b.denied + b.errors, 0)
				)} denied or failed. Drag across the chart to zoom."
				class="relative h-40 flex-1 cursor-col-resize touch-pan-y select-none"
				onpointerdown={pointerDown}
				onpointermove={pointerMove}
				onpointerup={pointerUp}
				onpointercancel={pointerUp}
				onpointerleave={() => {
					if (dragFrom === null) hovered = null;
				}}
			>
				<div class="pointer-events-none absolute inset-0 border-b border-border"></div>
				<div class="pointer-events-none absolute inset-0 flex items-end gap-px">
					{#each buckets as b (b.t)}
						<div class="flex h-full min-w-0 flex-1 flex-col justify-end">
							{#if b.errors > 0}
								<div
									class="w-full bg-destructive"
									style="height: {pct(
										b.errors
									)}%; border-top-left-radius: 3px; border-top-right-radius: 3px"
								></div>
							{/if}
							{#if b.denied > 0}
								<div
									class="w-full bg-warning {b.errors === 0 ? 'rounded-t-[3px]' : ''}"
									style="height: {pct(b.denied)}%"
								></div>
							{/if}
							{#if b.requests - b.denied - b.errors > 0}
								<div
									class="w-full bg-foreground/25 {b.errors === 0 && b.denied === 0
										? 'rounded-t-[3px]'
										: ''}"
									style="height: {pct(b.requests - b.denied - b.errors)}%"
								></div>
							{/if}
						</div>
					{/each}
				</div>

				{#if selection}
					<div
						class="pointer-events-none absolute inset-y-0 border-x border-foreground/40 bg-foreground/10"
						style="left: {(selection.lo / count) * 100}%; width: {((selection.hi -
							selection.lo +
							1) /
							count) *
							100}%"
					></div>
				{:else if hovered !== null}
					<div
						class="pointer-events-none absolute inset-y-0 w-px bg-foreground/20"
						style="left: {((hovered + 0.5) / count) * 100}%"
					></div>
				{/if}

				{#if hoveredBucket && hovered !== null && dragFrom === null}
					<!-- flips to the left half of the plot so it never runs off the card -->
					{@const center = ((hovered + 0.5) / count) * 100}
					<div
						class="pointer-events-none absolute top-0 z-10 w-44 rounded-lg border bg-popover p-2.5 text-xs shadow-lg"
						style={hovered < count / 2
							? `left: calc(${center}% + 0.75rem)`
							: `right: calc(${100 - center}% + 0.75rem)`}
					>
						<div class="mb-1.5 font-medium">{label(hoveredBucket.t)}</div>
						<div class="flex justify-between tabular-nums">
							<span class="text-muted-foreground">Requests</span>
							<span>{formatCount(hoveredBucket.requests)}</span>
						</div>
						<div class="flex justify-between tabular-nums">
							<span class="text-muted-foreground">Denied</span>
							<span>{formatCount(hoveredBucket.denied)}</span>
						</div>
						<div class="flex justify-between tabular-nums">
							<span class="text-muted-foreground">Errors</span>
							<span>{formatCount(hoveredBucket.errors)}</span>
						</div>
					</div>
				{/if}
			</div>
		</div>
		<div class="mt-1.5 ml-12 flex justify-between text-[10px] text-muted-foreground">
			{#each axisIndexes as i (i)}
				<span class="mono-data">{label(buckets[i]?.t ?? 0)}</span>
			{/each}
		</div>
	{/if}
</section>
