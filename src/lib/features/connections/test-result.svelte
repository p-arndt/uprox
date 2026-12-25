<script lang="ts">
	import StatusMark from '#lib/components/data/status-mark.svelte';
	import Notice from '#lib/components/layout/notice.svelte';
	import type { TestOutcome } from './connections';
	import { m } from '#lib/paraglide/messages.js';

	let { label, outcome }: { label: string; outcome: TestOutcome } = $props();
</script>

{#if outcome.status === 'ok'}
	<p role="status">
		<StatusMark
			status="normal"
			label={outcome.models === null
				? m.connections_works({ label })
				: m.connections_works_with_models({
						label,
						count: outcome.models,
						shown: outcome.models.toLocaleString('en-US')
					})}
		/>
	</p>
{:else if outcome.status === 'failed'}
	<Notice tone="alarm" title={m.connections_test_failed({ message: outcome.message })} />
{:else}
	<Notice tone="attention" title={m.connections_untested({ reason: outcome.reason })} />
{/if}
