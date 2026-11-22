<script lang="ts">
	import * as HoverCard from '#lib/components/ui/hover-card/index.js';
	import { formatCount } from '#lib/format.ts';
	import { tokenCount } from '#lib/features/requests/status.ts';

	// One cell for the token counts: "1.7K → 233". Hovering splits it into the
	// classes that bill differently. Input is the whole prompt, so cached and
	// cache-write tokens are shown as parts of it rather than added to it.

	let {
		input,
		output,
		cached,
		cacheWrite
	}: {
		input: number | null;
		output: number | null;
		cached: number | null;
		cacheWrite: number | null;
	} = $props();

	const parts = $derived([
		{ label: 'Input', value: input },
		{ label: 'Cached read', value: cached },
		{ label: 'Cache write', value: cacheWrite },
		{ label: 'Output', value: output }
	]);
</script>

{#if input != null || output != null}
	<HoverCard.Root openDelay={120}>
		<HoverCard.Trigger>
			{#snippet child({ props })}
				<span {...props} class="mono-data tabular-nums"
					>{tokenCount(input)} → {tokenCount(output)}</span
				>
			{/snippet}
		</HoverCard.Trigger>
		<HoverCard.Content class="w-56 p-3 text-xs" align="end">
			<dl class="space-y-1.5">
				{#each parts as part (part.label)}
					<div class="flex items-baseline justify-between gap-3">
						<dt class="text-muted-foreground">{part.label}</dt>
						<dd class="mono-data tabular-nums">
							{part.value == null ? '—' : formatCount(part.value)}
						</dd>
					</div>
				{/each}
			</dl>
			<p class="mt-2 text-[11px] text-muted-foreground">
				Cached and cache-write tokens are part of input.
			</p>
		</HoverCard.Content>
	</HoverCard.Root>
{:else}
	<span class="text-muted-foreground">—</span>
{/if}
