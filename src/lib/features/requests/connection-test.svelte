<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { applyAction, enhance } from '$app/forms';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import StatusMark from '#lib/components/data/status-mark.svelte';
	import type { ConnectionTest, GatewayResult } from '#lib/server/gateway-client.ts';

	// Posts to the action of the requests page.
	let { connectionId, label }: { connectionId: string; label: string } = $props();

	let pending = $state(false);
	let outcome = $state<{ ok: boolean; text: string } | null>(null);

	function describe(result: GatewayResult<ConnectionTest>): { ok: boolean; text: string } {
		if (result.status === 'not_found') {
			return { ok: false, text: m.connect_test_not_loaded() };
		}
		if (result.status === 'unavailable') {
			return { ok: false, text: m.connect_test_unavailable({ reason: result.reason }) };
		}
		if (!result.data.ok)
			return { ok: false, text: m.connect_test_failed({ message: result.data.message }) };
		const { models } = result.data;
		return {
			ok: true,
			text:
				models === null
					? m.connect_test_works({ label })
					: m.connect_test_works_models({ label, count: models })
		};
	}
</script>

<form
	method="post"
	action="?/test"
	class="flex flex-wrap items-center gap-x-4 gap-y-2"
	use:enhance={() => {
		pending = true;
		outcome = null;
		return async ({ result }) => {
			pending = false;
			if (result.type === 'success' && result.data?.test) {
				outcome = describe(result.data.test as GatewayResult<ConnectionTest>);
			} else if (result.type === 'failure') {
				outcome = {
					ok: false,
					text: String(result.data?.message ?? m.connect_test_could_not_run())
				};
			} else {
				await applyAction(result);
			}
		};
	}}
>
	<input type="hidden" name="connectionId" value={connectionId} />
	<SubmitButton {pending} variant="outline">{m.connect_test_button({ label })}</SubmitButton>
	<p role="status">
		{#if pending}
			<span class="text-muted-foreground">{m.connect_testing()}</span>
		{:else if outcome}<StatusMark
				status={outcome.ok ? 'normal' : 'alarm'}
				label={outcome.text}
			/>{/if}
	</p>
</form>
