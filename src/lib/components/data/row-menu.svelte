<script lang="ts" module>
	export interface RowAction {
		label: string;
		/** a link, or */
		href?: string;
		onSelect?: () => void;
		/** set apart at the end and coloured */
		destructive?: boolean;
	}
</script>

<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { goto } from '$app/navigation';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';

	let {
		name,
		actions
	}: {
		/** the row's name, so the button reads "Actions for ci-indexer" */
		name: string;
		/** leave out what the user may not do; without any, nothing renders */
		actions: RowAction[];
	} = $props();

	const normal = $derived(actions.filter((a) => !a.destructive));
	const destructive = $derived(actions.filter((a) => a.destructive));

	function run(action: RowAction) {
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- callers pass resolved paths
		if (action.href) goto(action.href);
		else action.onSelect?.();
	}
</script>

{#if actions.length}
	<DropdownMenu.Root>
		<DropdownMenu.Trigger>
			{#snippet child({ props })}
				<Button {...props} variant="ghost" size="icon-sm" aria-label={m.row_menu_actions({ name })}>
					<Ellipsis />
				</Button>
			{/snippet}
		</DropdownMenu.Trigger>
		<DropdownMenu.Content align="end" class="w-auto">
			{#each normal as action (action.label)}
				<DropdownMenu.Item onSelect={() => run(action)}>{action.label}</DropdownMenu.Item>
			{/each}
			{#if normal.length && destructive.length}<DropdownMenu.Separator />{/if}
			{#each destructive as action (action.label)}
				<DropdownMenu.Item variant="destructive" onSelect={() => run(action)}>
					{action.label}
				</DropdownMenu.Item>
			{/each}
		</DropdownMenu.Content>
	</DropdownMenu.Root>
{/if}
