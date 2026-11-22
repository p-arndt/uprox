<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import type { PlaygroundModelOption } from '../types.ts';
	import { MAX_RACERS, MIN_RACERS, type Race } from '../race.svelte.ts';
	import Composer from './composer.svelte';
	import ModelSelect from './model-select.svelte';
	import ThreadLog from './thread-log.svelte';

	let {
		race,
		models,
		system,
		draft = $bindable('')
	}: {
		race: Race;
		models: PlaygroundModelOption[];
		system: string;
		draft: string;
	} = $props();

	const nextModel = $derived(race.nextModel(models.map((m) => m.model)));

	function run() {
		const prompt = draft.trim();
		if (!prompt || race.busy) return;
		draft = '';
		void race.run(prompt, system);
	}
</script>

<section class="flex flex-col gap-5">
	<div class="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
		{#each race.columns as column (column.id)}
			{@const isCheapest = race.winners.cheapest.includes(String(column.id))}
			{@const isFastest = race.winners.fastest.includes(String(column.id))}
			<article class="flex min-w-0 flex-col gap-4 tile p-4" aria-label={column.model}>
				<header class="flex items-center gap-2">
					<div class="min-w-0 flex-1">
						<ModelSelect
							{models}
							value={column.model}
							label="Model for this column"
							onchange={(model) => (column.model = model)}
						/>
					</div>
					{#if race.columns.length > MIN_RACERS}
						<Button
							variant="ghost"
							size="icon-sm"
							class="rounded-lg"
							aria-label="Remove {column.model}"
							disabled={column.thread.busy}
							onclick={() => race.remove(column.id)}
						>
							<X class="size-4" />
						</Button>
					{/if}
				</header>
				{#if isCheapest || isFastest}
					<div class="flex flex-wrap gap-1.5">
						{#if isCheapest}
							<span
								class="rounded-full bg-brand-strong/15 px-2 py-0.5 mono-data text-[11px] text-foreground"
								>Cheapest</span
							>
						{/if}
						{#if isFastest}
							<span
								class="rounded-full bg-brand-strong/15 px-2 py-0.5 mono-data text-[11px] text-foreground"
								>Fastest</span
							>
						{/if}
					</div>
				{/if}
				<div class="min-h-[120px]">
					{#if column.thread.messages.length === 0}
						<p class="text-sm text-muted-foreground">No replies yet.</p>
					{:else}
						<ThreadLog thread={column.thread} />
					{/if}
				</div>
			</article>
		{/each}
	</div>

	<div class="flex flex-wrap items-center justify-between gap-3">
		<Button
			variant="outline"
			size="sm"
			class="rounded-lg"
			disabled={race.columns.length >= MAX_RACERS || !nextModel || race.busy}
			onclick={() => nextModel && race.add(nextModel)}
		>
			<Plus class="size-3.5" />
			Add model
		</Button>
		<p class="mono-data text-[11px] text-muted-foreground">
			{race.columns.length} of {MAX_RACERS} models
		</p>
	</div>

	<Composer
		bind:value={draft}
		busy={race.busy}
		disabled={race.columns.length === 0}
		placeholder="Send the same prompt to every model"
		sendLabel="Run all"
		onsend={run}
		onstop={() => race.stop()}
	/>
</section>
