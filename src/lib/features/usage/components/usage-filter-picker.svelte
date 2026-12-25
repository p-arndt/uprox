<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import SelectField from '#lib/components/form/select-field.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Command from '#lib/components/ui/command/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import {
		addFilterValue,
		dimensionLabel,
		filterText,
		removeFilterValue,
		valueHint,
		valueLabel,
		type UsageDimension,
		type UsageFilter,
		type UsageFilterOptions
	} from '#lib/features/usage/group.ts';

	let {
		filters,
		options,
		dims,
		onFilters
	}: {
		filters: UsageFilter[];
		/** undefined while they load */
		options: UsageFilterOptions | undefined;
		/** what can be filtered here */
		dims: { key: UsageDimension }[];
		onFilters: (next: UsageFilter[]) => void;
	} = $props();

	let picked = $state<UsageDimension | null>(null);
	const dim = $derived(dims.find((d) => d.key === picked)?.key ?? dims[0]?.key ?? 'model');
	const text = $derived(filterText(dim));

	const isOn = (value: string) => filters.some((f) => f.dim === dim && f.values.includes(value));
	const toggle = (value: string) =>
		onFilters(
			isOn(value) ? removeFilterValue(filters, dim, value) : addFilterValue(filters, dim, value)
		);
</script>

<Popover.Root>
	<Popover.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="outline" class="border-edge font-normal pointer-coarse:min-h-11">
				<Plus class="text-muted-foreground" />
				{m.usage_add_filter()}
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content align="start" class="w-80 max-w-[calc(100vw-2rem)] gap-0 p-0">
		<div class="border-b p-2">
			<SelectField
				aria-label={m.usage_filter_by()}
				value={dim}
				options={dims.map((d) => ({ value: d.key, label: dimensionLabel(d.key) }))}
				onValueChange={(value) => (picked = value as UsageDimension)}
			/>
		</div>
		{#key dim}
			<Command.Root>
				<Command.Input placeholder={text?.search()} aria-label={text?.search()} />
				<Command.List aria-multiselectable="true">
					<Command.Empty>{options ? text?.empty() : m.usage_loading()}</Command.Empty>
					{#each options?.[dim] ?? [] as option (option.value)}
						{const label = $derived(valueLabel(dim, option.value, option.label))}
						<Command.Item
							value={option.value}
							keywords={[label, valueHint(dim, option.value, option.hint) ?? '']}
							data-checked={isOn(option.value)}
							onSelect={() => toggle(option.value)}
						>
							<span class="min-w-0 truncate">{label}</span>
							{#if valueHint(dim, option.value, option.hint)}
								<span class="shrink-0 text-xs text-muted-foreground">
									{valueHint(dim, option.value, option.hint)}
								</span>
							{/if}
							{#if isOn(option.value)}<span class="sr-only">{m.usage_selected()}</span>{/if}
						</Command.Item>
					{/each}
				</Command.List>
			</Command.Root>
		{/key}
	</Popover.Content>
</Popover.Root>
