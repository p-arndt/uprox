<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { goto } from '$app/navigation';
	import * as Command from '#lib/components/ui/command/index.js';
	import type { NavItem, NavSection } from '#lib/nav.ts';

	let { open = $bindable(false), sections }: { open?: boolean; sections: NavSection[] } = $props();

	function onkeydown(event: KeyboardEvent) {
		if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey) && !event.altKey) {
			event.preventDefault();
			open = !open;
		}
	}

	function go(item: NavItem) {
		open = false;
		goto(item.href);
	}
</script>

<svelte:window {onkeydown} />

<Command.Dialog
	bind:open
	title={m.components_go_to_page()}
	description={m.command_palette_description()}
>
	<Command.Input placeholder={m.components_go_to_page()} aria-label={m.components_go_to_page()} />
	<Command.List>
		<Command.Empty>{m.command_palette_empty()}</Command.Empty>
		{#each sections as section (section.label)}
			<Command.Group heading={section.label}>
				{#each section.items as item (item.href)}
					<Command.Item value={item.label} onSelect={() => go(item)}>
						<item.icon class="text-muted-foreground" aria-hidden="true" />{item.label}
					</Command.Item>
				{/each}
			</Command.Group>
		{/each}
	</Command.List>
</Command.Dialog>
