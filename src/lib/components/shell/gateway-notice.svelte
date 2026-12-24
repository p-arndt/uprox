<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { Button } from '$lib/components/ui/button/index.js';
	import Notice from '$lib/components/layout/notice.svelte';

	let checking = $state(false);

	async function check() {
		if (checking) return;
		checking = true;
		await invalidateAll();
		checking = false;
	}
</script>

<Notice tone="alarm" title="The console cannot reach the gateway">
	LLM requests may be failing. You can still change settings, but effective limits and connection
	tests are unavailable.
	{#snippet action()}
		<Button
			variant="outline"
			size="sm"
			class="border-edge"
			aria-disabled={checking}
			onclick={check}
		>
			{checking ? 'Checking…' : 'Check again'}
		</Button>
	{/snippet}
</Notice>
