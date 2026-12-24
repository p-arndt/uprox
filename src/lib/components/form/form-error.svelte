<script lang="ts">
	import Notice from '$lib/components/layout/notice.svelte';

	// For a failure of the whole form. A problem with one field belongs in its FormField.
	let { message }: { message?: string | null } = $props();
</script>

{#if message}<Notice tone="alarm" title={message} />{/if}
