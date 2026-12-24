<script lang="ts">
	import type { ComponentProps, Snippet } from 'svelte';
	import ConfirmDialog from './confirm-dialog.svelte';

	// A button and its confirm dialog. From a row menu, use ConfirmDialog with bind:open.
	let {
		trigger,
		...dialog
	}: Omit<ComponentProps<typeof ConfirmDialog>, 'open'> & {
		/** the opening button; spread `props` onto it */
		trigger: Snippet<[{ props: Record<string, unknown> }]>;
	} = $props();

	let open = $state(false);
</script>

{@render trigger({
	props: { onclick: () => (open = true), 'aria-haspopup': 'dialog', 'aria-expanded': open }
})}
<ConfirmDialog bind:open {...dialog} />
