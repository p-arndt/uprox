<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import * as Command from '#lib/components/ui/command/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import type { SelectOption } from './form-options';
	import { aroundSlot, SLOT } from '#lib/i18n.ts';

	// Several choices from a long list. The control only: put it in a FormField.
	let {
		id,
		name,
		values = $bindable([]),
		options,
		placeholder = m.components_select(),
		searchLabel = m.components_search(),
		allowCustom = false,
		mono = false,
		...aria
	}: {
		id?: string;
		/** one hidden input per value, read with formData.getAll */
		name?: string;
		values?: string[];
		options: SelectOption[];
		/** what an empty selection means: "All models" */
		placeholder?: string;
		searchLabel?: string;
		/** offers the typed text as a value, e.g. a pattern like claude-* */
		allowCustom?: boolean;
		/** for identifiers such as model names */
		mono?: boolean;
		'aria-label'?: string;
		'aria-describedby'?: string;
		'aria-invalid'?: true;
	} = $props();

	let open = $state(false);
	let query = $state('');

	const [useBefore, useAfter] = $derived(aroundSlot(m.components_use_value({ value: SLOT })));
	const labelOf = (v: string) => options.find((o) => o.value === v)?.label ?? v;
	const custom = $derived(query.trim());
	const offerCustom = $derived(
		allowCustom &&
			custom !== '' &&
			!options.some((o) => o.value === custom) &&
			!values.includes(custom)
	);
	// Typed values are not among the options, but must stay removable.
	const listed = $derived([
		...values
			.filter((v) => !options.some((o) => o.value === v))
			.map((v) => ({ value: v, label: v })),
		...options
	]);

	function choose(next: string) {
		values = values.includes(next) ? values.filter((v) => v !== next) : [...values, next];
		query = '';
	}
</script>

{#if name}
	{#each values as v (v)}<input type="hidden" {name} value={v} />{/each}
{/if}

<Popover.Root bind:open onOpenChange={() => (query = '')}>
	<Popover.Trigger
		{id}
		{...aria}
		data-slot="select-trigger"
		aria-haspopup="listbox"
		class="flex h-9 w-full items-center justify-between gap-2 rounded-lg border bg-raised px-3 text-left aria-invalid:border-destructive"
	>
		<span
			class="min-w-0 truncate {values.length ? (mono ? 'font-mono' : '') : 'text-muted-foreground'}"
		>
			{values.length ? values.map(labelOf).join(', ') : placeholder}
		</span>
		{#if values.length > 1}
			<span class="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
				{m.multi_select_selected({ count: values.length })}
			</span>
		{/if}
		<ChevronDown class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
	</Popover.Trigger>
	<Popover.Content align="start" class="w-(--bits-popover-anchor-width) min-w-64 p-0">
		<Command.Root>
			<Command.Input bind:value={query} placeholder={searchLabel} aria-label={searchLabel} />
			<Command.List aria-multiselectable="true">
				{#if !offerCustom}<Command.Empty>{m.components_no_match()}</Command.Empty>{/if}
				<Command.Group>
					{#each listed as option (option.value)}
						<Command.Item
							value={option.value}
							keywords={[option.label]}
							data-checked={values.includes(option.value)}
							onSelect={() => choose(option.value)}
						>
							<span class="min-w-0 truncate {mono ? 'font-mono' : ''}">{option.label}</span>
							{#if values.includes(option.value)}<span class="sr-only">
									{m.components_selected()}
								</span>{/if}
						</Command.Item>
					{/each}
				</Command.Group>
				{#if offerCustom}
					<!-- Kept out of the ranking, so Enter picks a real match first. -->
					<Command.Group forceMount value="custom">
						<Command.Item forceMount value="Use typed text" onSelect={() => choose(custom)}>
							{useBefore}<span class="font-mono">{custom}</span>{useAfter}
						</Command.Item>
					</Command.Group>
				{/if}
			</Command.List>
			{#if values.length}
				<div class="border-t p-1">
					<button
						type="button"
						class="min-h-8 w-full rounded-sm px-2 text-left text-muted-foreground hover:text-foreground pointer-coarse:min-h-11"
						onclick={() => (values = [])}
					>
						{m.multi_select_clear()}
					</button>
				</div>
			{/if}
		</Command.Root>
	</Popover.Content>
</Popover.Root>
