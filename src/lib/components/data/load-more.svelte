<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import Count from './count.svelte';

	let {
		shown,
		hasMore,
		loading = false,
		unit,
		error,
		onLoad
	}: {
		shown: number;
		hasMore: boolean;
		loading?: boolean;
		/** e.g. ['request', 'requests'] */
		unit: [string, string];
		error?: string | null;
		onLoad: () => void;
	} = $props();
</script>

<div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
	{#if hasMore}
		<Button
			variant="outline"
			size="sm"
			aria-disabled={loading}
			onclick={() => !loading && onLoad()}
		>
			{loading ? m.load_more_loading() : error ? m.components_try_again() : m.load_more_load()}
		</Button>
	{/if}
	<p class="text-muted-foreground" role="status">
		{#if error}<span class="text-alarm">{error}</span>{:else}<Count value={shown} {unit} />
			{m.load_more_shown()}{/if}
	</p>
</div>
