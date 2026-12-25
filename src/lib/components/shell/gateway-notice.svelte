<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { refreshAll } from '$app/navigation';
	import { Button } from '#lib/components/ui/button/index.js';
	import Notice from '#lib/components/layout/notice.svelte';

	let checking = $state(false);

	async function check() {
		if (checking) return;
		checking = true;
		await refreshAll();
		checking = false;
	}
</script>

<Notice tone="alarm" title={m.gateway_notice_title()}>
	{m.gateway_notice_body()}
	{#snippet action()}
		<Button
			variant="outline"
			size="sm"
			class="border-edge"
			aria-disabled={checking}
			onclick={check}
		>
			{checking ? m.components_checking() : m.components_check_again()}
		</Button>
	{/snippet}
</Notice>
