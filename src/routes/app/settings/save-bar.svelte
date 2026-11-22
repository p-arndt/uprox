<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';

	// Shown only while the section has edits. It sits inside the section's form,
	// so Save submits every field of the section in one request.

	let { dirty, pending, onDiscard }: { dirty: boolean; pending: boolean; onDiscard: () => void } =
		$props();
</script>

<svelte:window
	onbeforeunload={(event) => {
		// Browsers show their own leave-page prompt for a reload or a closed tab.
		if (dirty) event.preventDefault();
	}}
/>

{#if dirty}
	<div
		role="status"
		class="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card px-4 py-3 shadow-lg"
	>
		<p class="text-sm">
			<span class="font-medium">Unsaved changes</span>
			<span class="text-muted-foreground"> · Save or discard before you leave</span>
		</p>
		<div class="flex shrink-0 items-center gap-2">
			<Button type="button" variant="ghost" disabled={pending} onclick={onDiscard}>Discard</Button>
			<Button type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save'}</Button>
		</div>
	</div>
{/if}
