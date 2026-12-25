<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { refreshAll } from '$app/navigation';
	import { Button } from '#lib/components/ui/button/index.js';
	import AuthShell from '#lib/features/auth/components/auth-shell.svelte';
	import { aroundSlot, SLOT } from '#lib/i18n.ts';

	let { email }: { email: string } = $props();

	const [before, after] = $derived(aroundSlot(m.no_access_signed_in({ email: SLOT })));

	let checking = $state(false);
	let checked = $state(false);

	async function check() {
		if (checking) return;
		checking = true;
		await refreshAll();
		checking = false;
		checked = true;
	}
</script>

<svelte:head><title>{m.no_access_title()}</title></svelte:head>

<AuthShell title={m.no_access_heading()}>
	<p>
		{before}<span class="font-medium break-all">{email}</span>{after}
	</p>
	<div class="flex flex-wrap items-center gap-2">
		<Button aria-disabled={checking} onclick={check}>
			{checking ? m.components_checking() : m.components_check_again()}
		</Button>
		<form method="post" action="/signout">
			<Button type="submit" variant="outline" class="border-edge">{m.no_access_sign_out()}</Button>
		</form>
	</div>
	<p role="status" class="min-h-5 text-muted-foreground">
		{checked && !checking ? m.no_access_still_none() : ''}
	</p>
</AuthShell>
