<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button/index.js';
	import AuthShell from '#lib/features/auth/components/auth-shell.svelte';

	// Outside the console's frame: a wrong address, or the console itself failed to load.
	const missing = $derived(page.status === 404);
</script>

<svelte:head>
	<title>{missing ? m.components_not_found() : m.components_error()} · uprox</title>
</svelte:head>

<AuthShell
	title={missing ? m.components_not_found() : m.components_page_load_failed()}
	description={missing ? m.components_no_page_at_address() : m.components_retry_hint()}
	still
>
	<div class="flex flex-wrap gap-2">
		{#if !missing}<Button onclick={() => location.reload()}>{m.components_try_again()}</Button>{/if}
		<Button href={resolve('/app')} variant="outline" class="border-edge">
			{m.components_go_to_overview()}
		</Button>
	</div>
</AuthShell>
