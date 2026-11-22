<script lang="ts">
	import { enhance } from '$app/forms';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import EntityDialog from '#lib/components/form/entity-dialog.svelte';
	import FormError from '#lib/components/form/form-error.svelte';
	import { endpointPlaceholder } from '#lib/components/form/form-options.ts';
	import {
		credentialNoun,
		labelPlaceholder,
		type ProviderMetaDraft
	} from '#lib/features/providers/providers.ts';

	let {
		editingMeta,
		message,
		onClose
	}: {
		/** the secret whose label / endpoint / priority is being edited, or null when closed */
		editingMeta: ProviderMetaDraft | null;
		message?: string;
		onClose: () => void;
	} = $props();

	let pending = $state(false);
</script>

<!-- Edit details -->
<EntityDialog
	open={editingMeta !== null}
	{onClose}
	title="Edit {editingMeta?.providerLabel} {credentialNoun(editingMeta?.requiresEndpoint ?? false)}"
	description="Update the label, endpoint and priority. The stored key is unchanged."
>
	<form
		method="post"
		action="?/editMeta"
		class="space-y-4"
		use:enhance={() => {
			pending = true;
			return async ({ update }) => {
				await update();
				pending = false;
			};
		}}
	>
		<input type="hidden" name="id" value={editingMeta?.id} />
		<input type="hidden" name="provider" value={editingMeta?.provider} />
		{#if editingMeta?.requiresEndpoint}
			<div class="space-y-2">
				<Label for="meta-baseUrl">Endpoint URL</Label>
				<Input
					id="meta-baseUrl"
					name="baseUrl"
					type="url"
					placeholder={endpointPlaceholder(editingMeta?.provider)}
					value={editingMeta?.baseUrl ?? ''}
					autocomplete="off"
					required
				/>
			</div>
		{/if}
		<div class="grid grid-cols-2 gap-3">
			<div class="space-y-2">
				<Label for="meta-label">Label</Label>
				<Input
					id="meta-label"
					name="label"
					value={editingMeta?.label ?? ''}
					placeholder={labelPlaceholder(editingMeta?.provider)}
				/>
			</div>
			<div class="space-y-2">
				<Label for="meta-priority">Priority</Label>
				<Input
					id="meta-priority"
					name="priority"
					type="number"
					value={editingMeta?.priority ?? 0}
				/>
			</div>
		</div>
		<FormError {message} />
		<Dialog.Footer>
			<Button type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save details'}</Button>
		</Dialog.Footer>
	</form>
</EntityDialog>
