<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { Button } from '$lib/components/ui/button/index.js';
	import AuthShell from '$lib/features/auth/components/auth-shell.svelte';

	let { email }: { email: string } = $props();

	let checking = $state(false);
	let checked = $state(false);

	async function check() {
		if (checking) return;
		checking = true;
		await invalidateAll();
		checking = false;
		checked = true;
	}
</script>

<svelte:head><title>No access · uprox</title></svelte:head>

<AuthShell title="You don't have access yet">
	<p>
		You are signed in as <span class="font-medium break-all">{email}</span>, but no role has been
		assigned to this account. Ask an owner or admin to add one under Members.
	</p>
	<div class="flex flex-wrap items-center gap-2">
		<Button aria-disabled={checking} onclick={check}>
			{checking ? 'Checking…' : 'Check again'}
		</Button>
		<form method="post" action="/signout">
			<Button type="submit" variant="outline" class="border-edge">Sign out</Button>
		</form>
	</div>
	<p role="status" class="min-h-5 text-muted-foreground">
		{checked && !checking ? 'Still no role on this account.' : ''}
	</p>
</AuthShell>
