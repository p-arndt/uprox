<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import * as Command from '#lib/components/ui/command/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Plus from '@lucide/svelte/icons/plus';
	import type { SelectOption } from './form-options';
	import { aroundSlot, SLOT } from '#lib/i18n.ts';

	// One choice from a list too long for a select. The control only: put it in a FormField.
	let {
		id,
		name,
		value = $bindable(''),
		options,
		placeholder = m.components_select(),
		searchLabel = m.components_search(),
		allowCustom = false,
		create,
		mono = false,
		...aria
	}: {
		id?: string;
		/** submits with the form under this name */
		name?: string;
		value?: string;
		options: SelectOption[];
		/** shown while nothing is selected */
		placeholder?: string;
		searchLabel?: string;
		/** offers the typed text as a value, e.g. a pattern like claude-* */
		allowCustom?: boolean;
		/** what a typed name creates, e.g. "team"; the value is then that name */
		create?: 'team';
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
	const known = $derived(
		options.some((o) =>
			create ? o.label.toLowerCase() === custom.toLowerCase() : o.value === custom
		)
	);
	const offerCustom = $derived((allowCustom || !!create) && custom !== '' && !known);
	const isNew = $derived(!!create && value !== '' && !options.some((o) => o.value === value));

	function choose(next: string) {
		value = next;
		open = false;
	}
</script>

{#if name}<input type="hidden" {name} {value} />{/if}

<Popover.Root bind:open onOpenChange={() => (query = '')}>
	<Popover.Trigger
		{id}
		{...aria}
		data-slot="select-trigger"
		aria-haspopup="listbox"
		class="flex h-9 w-full items-center justify-between gap-2 rounded-lg border bg-raised px-3 text-left aria-invalid:border-destructive"
	>
		<span class="min-w-0 truncate {value ? (mono ? 'font-mono' : '') : 'text-muted-foreground'}">
			{value ? labelOf(value) : placeholder}
		</span>
		{#if isNew}<span class="ml-auto shrink-0 text-muted-foreground">
				{m.combobox_new_team()}
			</span>{/if}
		<ChevronDown class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
	</Popover.Trigger>
	<Popover.Content align="start" class="w-(--bits-popover-anchor-width) min-w-64 p-0">
		<Command.Root>
			<Command.Input
				bind:value={query}
				placeholder={searchLabel}
				aria-label={searchLabel}
				maxlength={create ? 100 : undefined}
			/>
			<Command.List>
				{#if !offerCustom}<Command.Empty>{m.components_no_match()}</Command.Empty>{/if}
				<Command.Group>
					{#each options as option (option.value)}
						<Command.Item
							value={option.value}
							keywords={[option.label]}
							data-checked={option.value === value}
							onSelect={() => choose(option.value)}
						>
							<span class="min-w-0 truncate {mono ? 'font-mono' : ''}">{option.label}</span>
							{#if option.value === value}<span class="sr-only">
									{m.components_selected()}
								</span>{/if}
						</Command.Item>
					{/each}
				</Command.Group>
				{#if offerCustom}
					<!-- Kept out of the ranking, so Enter picks a real match first. -->
					<Command.Group forceMount value="custom">
						<Command.Item forceMount value="Use typed text" onSelect={() => choose(custom)}>
							{#if create}
								<Plus aria-hidden="true" />
								<span class="min-w-0 truncate">
									{m.combobox_create_team({ name: custom })}
								</span>
							{:else}
								{useBefore}<span class="font-mono">{custom}</span>{useAfter}
							{/if}
						</Command.Item>
					</Command.Group>
				{/if}
			</Command.List>
			{#if create && custom === ''}
				<p class="border-t px-3 py-2 text-xs text-muted-foreground">
					{m.combobox_type_new_team()}
				</p>
			{/if}
		</Command.Root>
	</Popover.Content>
</Popover.Root>
