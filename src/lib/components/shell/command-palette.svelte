<script lang="ts">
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

<Command.Dialog bind:open title="Go to page" description="Type a page name and press Enter">
	<Command.Input placeholder="Go to page" aria-label="Go to page" />
	<Command.List>
		<Command.Empty>No page with that name</Command.Empty>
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
