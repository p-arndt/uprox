<script lang="ts">
	import { enhance } from '$app/forms';
	import EntityDialog from '#lib/components/form/entity-dialog.svelte';
	import FormError from '#lib/components/form/form-error.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import { ROTATION_OVERLAP_OPTIONS } from '#lib/features/tokens/token-helpers.ts';

	// Replaces a token's secret. The server answers with the new secret, which the
	// page reveals in the same dialog it uses after a create, so this one only
	// collects the overlap window.

	let {
		open,
		onClose,
		action,
		tokenId,
		tokenName,
		message
	}: {
		open: boolean;
		onClose: () => void;
		/** the form action to POST, e.g. '?/rotate' */
		action: string;
		/** sent as the hidden `id`; omit on the detail page, whose route carries it */
		tokenId?: string;
		tokenName: string;
		message?: string;
	} = $props();

	// an overlap is the safer default: clients get time to switch over
	let overlap = $state('3600');
	let pending = $state(false);
</script>

<EntityDialog
	{open}
	{onClose}
	title={`Rotate “${tokenName}”`}
	description="Issues a new secret with the same name, scope, limits and expiry. Choose how long the current secret keeps working while clients switch over."
>
	<form
		method="post"
		{action}
		class="space-y-4"
		use:enhance={() => {
			pending = true;
			return async ({ result, update }) => {
				pending = false;
				// a failure keeps the dialog open so its message can show
				if (result.type === 'success') onClose();
				await update({ reset: false });
			};
		}}
	>
		{#if tokenId}
			<input type="hidden" name="id" value={tokenId} />
		{/if}
		<input type="hidden" name="overlapSeconds" value={overlap} />

		<RadioGroup.Root bind:value={overlap} class="gap-2" aria-label="Old secret keeps working">
			{#each ROTATION_OVERLAP_OPTIONS as o (o.value)}
				<Label
					for="rotate-overlap-{o.value}"
					class="flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 font-normal has-data-checked:border-primary has-data-checked:bg-accent/40"
				>
					<RadioGroup.Item id="rotate-overlap-{o.value}" value={o.value} class="mt-0.5" />
					<span class="grid gap-0.5">
						<span class="font-medium">{o.label}</span>
						<span class="text-xs text-muted-foreground">{o.hint}</span>
					</span>
				</Label>
			{/each}
		</RadioGroup.Root>

		<FormError {message} />

		<div class="flex justify-end gap-2">
			<Button type="button" variant="outline" onclick={onClose} disabled={pending}>Cancel</Button>
			<Button type="submit" disabled={pending}>{pending ? 'Rotating…' : 'Rotate token'}</Button>
		</div>
	</form>
</EntityDialog>
