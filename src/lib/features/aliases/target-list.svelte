<script lang="ts">
	import { tick } from 'svelte';
	import Combobox from '#lib/components/form/combobox.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import X from '@lucide/svelte/icons/x';
	import { MAX_TARGETS, moved, targetHint, type TargetContext } from './alias-targets';

	interface Entry {
		id: number;
		value: string;
	}

	let {
		entries = $bindable(),
		options,
		context,
		errors
	}: {
		/** in the order they are tried; ids are unique within the list */
		entries: Entry[];
		options: string[];
		context: TargetContext;
		/** per entry, by position */
		errors: (string | null)[];
	} = $props();

	let list = $state<HTMLOListElement>();
	let announcement = $state('');
	const uid = $props.id();
	const selectOptions = $derived(options.map((value) => ({ value, label: value })));

	const focus = (part: string, id: number) =>
		list?.querySelector<HTMLElement>(`[data-focus="${part}-${id}"]`)?.focus();

	async function move(index: number, step: -1 | 1) {
		const to = index + step;
		const entry = entries[index];
		if (!entry || to < 0 || to >= entries.length) return;
		entries = moved(entries, index, to);
		announcement = `${entry.value || 'Empty target'} is now number ${to + 1} of ${entries.length}`;
		// the browser drops the focus of a moved element
		await tick();
		focus(step < 0 ? 'up' : 'down', entry.id);
	}

	async function remove(index: number) {
		const entry = entries[index];
		if (!entry) return;
		entries = entries.filter((e) => e.id !== entry.id);
		announcement = `${entry.value || 'Empty target'} removed`;
		await tick();
		const next = entries[Math.min(index, entries.length - 1)];
		if (next) focus(entries.length > 1 ? 'remove' : 'up', next.id);
	}

	async function add() {
		const id = Math.max(0, ...entries.map((e) => e.id)) + 1;
		entries = [...entries, { id, value: '' }];
		await tick();
		document.getElementById(`${uid}-${id}`)?.focus();
	}
</script>

<div role="group" aria-labelledby="{uid}-title" aria-describedby="{uid}-help">
	<p id="{uid}-title" class="mb-1.5 font-medium">Targets, tried in order</p>
	<ol bind:this={list} class="border-t">
		{#each entries as entry, i (entry.id)}
			{const error = $derived(errors[i])}
			{const hint = $derived(error ? null : targetHint(entry.value, context))}
			<li class="grid grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-x-2 border-b py-2">
				<span class="pt-2 text-muted-foreground tabular-nums">{i + 1}</span>
				<div class="min-w-0">
					<div class="flex items-center gap-1 max-sm:flex-wrap">
						<div class="min-w-0 flex-1 max-sm:basis-full">
							<Combobox
								id="{uid}-{entry.id}"
								aria-label="Target {i + 1}{entry.value ? `, ${entry.value}` : ''}"
								aria-describedby={error || hint ? `${uid}-${entry.id}-help` : undefined}
								aria-invalid={error ? true : undefined}
								bind:value={entry.value}
								options={selectOptions}
								placeholder="Choose or type a model"
								searchLabel="Search or type a model"
								allowCustom
								mono
							/>
						</div>
						<Button
							variant="ghost"
							size="icon-sm"
							class="aria-disabled:opacity-40"
							data-focus="up-{entry.id}"
							aria-label="Move {entry.value || `target ${i + 1}`} up"
							title="Move up"
							aria-disabled={i === 0}
							onclick={() => move(i, -1)}
						>
							<ArrowUp />
						</Button>
						<Button
							variant="ghost"
							size="icon-sm"
							class="aria-disabled:opacity-40"
							data-focus="down-{entry.id}"
							aria-label="Move {entry.value || `target ${i + 1}`} down"
							title="Move down"
							aria-disabled={i === entries.length - 1}
							onclick={() => move(i, 1)}
						>
							<ArrowDown />
						</Button>
						{#if entries.length > 1}
							<Button
								variant="ghost"
								size="icon-sm"
								data-focus="remove-{entry.id}"
								aria-label="Remove {entry.value || `target ${i + 1}`}"
								title="Remove"
								onclick={() => remove(i)}
							>
								<X />
							</Button>
						{/if}
					</div>
					{#if error || hint}
						<p
							id="{uid}-{entry.id}-help"
							class="mt-1 {error ? 'text-alarm' : 'text-attention-ink'}"
						>
							{error ?? hint}
						</p>
					{/if}
				</div>
			</li>
		{/each}
	</ol>
	{#if entries.length < MAX_TARGETS}
		<Button variant="outline" size="sm" class="mt-3" onclick={add}>Add fallback</Button>
	{/if}
	<p id="{uid}-help" class="mt-3 text-muted-foreground">
		The next target is used only if the one before fails before its answer starts. A target whose
		connection the token may not use is skipped.
	</p>
	<p class="sr-only" role="status">{announcement}</p>
</div>
