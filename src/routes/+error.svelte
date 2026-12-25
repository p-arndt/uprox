<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button/index.js';
	import AuthShell from '#lib/features/auth/components/auth-shell.svelte';

	// Outside the console's frame: a wrong address, or the console itself failed to load.
	const missing = $derived(page.status === 404);
</script>

<svelte:head><title>{missing ? 'Not found' : 'Error'} · uprox</title></svelte:head>

<AuthShell
	title={missing ? 'Not found' : 'This page could not be loaded'}
	description={missing
		? 'There is no page at this address.'
		: 'Try again. If it keeps failing, check the console log.'}
	still
>
	<div class="flex flex-wrap gap-2">
		{#if !missing}<Button onclick={() => location.reload()}>Try again</Button>{/if}
		<Button href={resolve('/app')} variant="outline" class="border-edge">Go to overview</Button>
	</div>
</AuthShell>
