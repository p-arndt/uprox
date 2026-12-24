<script lang="ts">
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { FORM_DIALOG, SECRET_DIALOG } from './dialog-frame';
	import { SecretGuard } from './secret-guard.svelte';
	import TokenCreate from './token-create.svelte';
	import type { TokenDefaults, TokenProject } from './token-form';

	let {
		open,
		projects,
		defaults,
		onclose
	}: {
		open: boolean;
		projects: TokenProject[];
		defaults: TokenDefaults;
		onclose: () => void;
	} = $props();

	const guard = new SecretGuard();
	let created = $state(false);

	function close() {
		guard.release();
		created = false;
		onclose();
	}
</script>

<Dialog.Root {open} onOpenChange={(value) => !value && close()}>
	<Dialog.Content
		class={created ? SECRET_DIALOG : FORM_DIALOG}
		showCloseButton={!guard.holding}
		onEscapeKeydown={guard.block}
		onInteractOutside={guard.block}
	>
		<TokenCreate
			{projects}
			{defaults}
			reminders={guard.reminders}
			oncreated={(token) => {
				created = true;
				guard.hold(token.recopyable);
			}}
			oncopied={guard.release}
			oncancel={close}
			ondone={close}
		/>
	</Dialog.Content>
</Dialog.Root>
