<script lang="ts" module>
	// Several forms of one page can be dirty at once, and only one of them may ask.
	let asking = false;
	let leaving = false;
</script>

<script lang="ts">
	import { beforeNavigate, goto } from '$app/navigation';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { m } from '#lib/paraglide/messages.js';

	let { dirty }: { dirty: boolean } = $props();

	let open = $state(false);
	let keep = $state<HTMLElement | null>(null);
	let resume: (() => Promise<void> | void) | null = null;

	beforeNavigate((navigation) => {
		// only the address changes, the form stays
		if (navigation.shallow && navigation.type === 'goto') return;
		if (!dirty || leaving) return;
		navigation.cancel();
		// closing the tab shows the browser's own question
		if (navigation.type === 'leave' || asking || !navigation.to) return;
		const { url } = navigation.to;
		const delta = navigation.type === 'popstate' ? navigation.delta : undefined;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- the address is the one just requested
		resume = () => (delta ? history.go(delta) : goto(url));
		asking = true;
		open = true;
	});

	async function discard() {
		leaving = true;
		open = false;
		await resume?.();
		// history.go returns before its navigation starts
		setTimeout(() => (leaving = false), 200);
	}
</script>

<AlertDialog.Root
	bind:open
	onOpenChangeComplete={(value) => {
		if (!value) asking = false;
	}}
>
	<AlertDialog.Content
		class="gap-5 rounded-xl"
		onOpenAutoFocus={(event) => {
			event.preventDefault();
			keep?.focus();
		}}
	>
		<AlertDialog.Header class="place-items-start text-left">
			<AlertDialog.Title class="text-base font-semibold">
				{m.limits_leave_title()}
			</AlertDialog.Title>
			<AlertDialog.Description class="text-sm">
				{m.limits_leave_body()}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<div class="flex flex-wrap justify-end gap-2">
			<AlertDialog.Cancel type="button" class="border-edge" bind:ref={keep}>
				{m.limits_keep_editing()}
			</AlertDialog.Cancel>
			<AlertDialog.Action onclick={discard}>{m.limits_discard()}</AlertDialog.Action>
		</div>
	</AlertDialog.Content>
</AlertDialog.Root>
