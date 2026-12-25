<script lang="ts">
	import Combobox from '#lib/components/form/combobox.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { modelPatternError, unknownModelPatterns } from '#lib/model-patterns.ts';
	import X from '@lucide/svelte/icons/x';
	import { addModels } from './limit-draft';

	let {
		id,
		values = $bindable(),
		models,
		aliases,
		invalid
	}: {
		id: string;
		values: string[];
		/** null while unknown; then no name is called unknown either */
		models: string[] | null;
		aliases: string[];
		invalid: boolean;
	} = $props();

	const known = $derived([...aliases, ...(models ?? [])]);
	const options = $derived(
		[...new Set(known)].filter((m) => !values.includes(m)).map((m) => ({ value: m, label: m }))
	);
	const unknown = $derived(
		// a qualified name such as "azure-eu/gpt-6" is known by its last part
		models
			? unknownModelPatterns(values, known).filter(
					(v) =>
						!v.includes('/') ||
						unknownModelPatterns([v.slice(v.indexOf('/') + 1)], known).length > 0
				)
			: []
	);
</script>

<div class="max-w-md">
	<Combobox
		{id}
		bind:value={() => '', (next) => (values = addModels(values, next))}
		{options}
		placeholder={m.limits_model_placeholder()}
		searchLabel={m.limits_model_search_label()}
		allowCustom
		mono
		aria-label={m.limits_add_model()}
		aria-describedby="{id}-rule"
		aria-invalid={invalid ? true : undefined}
	/>
</div>
{#if values.length}
	<ul class="max-w-md divide-y border-y" aria-label={m.limits_field_allowed_models()}>
		{#each values as value (value)}
			<li class="flex min-h-9 items-center gap-3">
				<div class="min-w-0 flex-1 py-1.5">
					<span class="font-mono break-all {modelPatternError(value) ? 'text-alarm' : ''}">
						{value}
					</span>
					{#if unknown.includes(value)}
						<span class="block text-xs text-muted-foreground">
							{m.limits_model_unknown()}
						</span>
					{/if}
				</div>
				<button
					type="button"
					class="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground pointer-coarse:size-11"
					aria-label={m.limits_remove_model({ name: value })}
					onclick={() => (values = values.filter((v) => v !== value))}
				>
					<X class="size-4" aria-hidden="true" />
				</button>
			</li>
		{/each}
	</ul>
{/if}
