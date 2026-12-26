<script lang="ts" generics="K extends string">
	import Plus from '@lucide/svelte/icons/plus';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Command from '#lib/components/ui/command/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import { m } from '#lib/paraglide/messages.js';

	type Facet = {
		key: K;
		label: string;
		/** names the search field: "Search projects" */
		search: string;
		empty: string;
		/** undefined while they load */
		options: { value: string; label: string; hint?: string | null }[] | undefined;
		selected: readonly string[];
	};

	// What can be filtered on the left, its values on the right, so both stay in view.
	let { facets, ontoggle }: { facets: Facet[]; ontoggle: (key: K, value: string) => void } =
		$props();

	let picked = $state<K | null>(null);
	const facet = $derived(facets.find((f) => f.key === picked) ?? facets[0]);
</script>

<Popover.Root>
	<Popover.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="outline" class="pointer-coarse:min-h-11">
				<Plus class="text-muted-foreground" />
				{m.usage_add_filter()}
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content
		align="start"
		collisionPadding={16}
		class="w-[27rem] max-w-[calc(100vw-2rem)] flex-row gap-0 overflow-hidden p-0"
	>
		<div
			role="group"
			aria-label={m.usage_filter_by()}
			class="flex w-36 shrink-0 flex-col gap-0.5 border-r p-1.5 max-sm:w-30"
		>
			{#each facets as f (f.key)}
				<button
					type="button"
					aria-pressed={f === facet}
					onclick={() => (picked = f.key)}
					class="flex min-h-8 items-center justify-between gap-2 rounded-md px-2.5 text-left font-medium pointer-coarse:min-h-11 {f ===
					facet
						? 'bg-accent text-foreground'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					<span class="min-w-0 truncate">{f.label}</span>
					{#if f.selected.length}<span class="text-xs text-primary">{f.selected.length}</span>{/if}
				</button>
			{/each}
		</div>
		{#if facet}
			{#key facet.key}
				<Command.Root class="min-w-0 flex-1">
					<Command.Input placeholder={facet.search} aria-label={facet.search} />
					<Command.List aria-multiselectable="true" class="mt-1 h-64">
						<Command.Empty>{facet.options ? facet.empty : m.usage_loading()}</Command.Empty>
						{#each facet.options ?? [] as option (option.value)}
							{const on = $derived(facet.selected.includes(option.value))}
							<Command.Item
								value={option.value}
								keywords={[option.label, option.hint ?? '']}
								data-checked={on}
								onSelect={() => ontoggle(facet.key, option.value)}
							>
								<span class="min-w-0 truncate">{option.label}</span>
								{#if option.hint}
									<span class="shrink-0 text-xs text-muted-foreground">{option.hint}</span>
								{/if}
								{#if on}<span class="sr-only">{m.usage_selected()}</span>{/if}
							</Command.Item>
						{/each}
					</Command.List>
				</Command.Root>
			{/key}
		{/if}
	</Popover.Content>
</Popover.Root>
