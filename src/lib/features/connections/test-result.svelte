<script lang="ts">
	import StatusMark from '#lib/components/data/status-mark.svelte';
	import Notice from '#lib/components/layout/notice.svelte';
	import { modelCountText, type TestOutcome } from './connections';

	let { label, outcome }: { label: string; outcome: TestOutcome } = $props();
</script>

{#if outcome.status === 'ok'}
	<p role="status">
		<StatusMark
			status="normal"
			label={outcome.models === null
				? `${label} works.`
				: `${label} works. ${modelCountText(outcome.models)} found.`}
		/>
	</p>
{:else if outcome.status === 'failed'}
	<Notice tone="alarm" title="Saved, but the test failed: {outcome.message}" />
{:else}
	<Notice
		tone="attention"
		title="Saved, but not tested. The gateway is not answering: {outcome.reason}"
	/>
{/if}
