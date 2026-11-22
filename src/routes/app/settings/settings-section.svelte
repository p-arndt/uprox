<script lang="ts">
	import type { Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import FormError from '#lib/components/form/form-error.svelte';
	import SaveBar from './save-bar.svelte';

	// One settings section: a form posting to the section's default action, with
	// its fields inside a disabled-able fieldset and the save bar at the end.
	// The bar is the only way to save, so there is no per-card button to miss.

	let {
		draft,
		readonly = false,
		children
	}: {
		draft: { readonly dirty: boolean; reset: () => void };
		/** show the values without letting the viewer change them */
		readonly?: boolean;
		children: Snippet;
	} = $props();

	let pending = $state(false);
	let error = $state<string | null>(null);

	function discard() {
		draft.reset();
		error = null;
	}
</script>

<form
	method="post"
	action="?/save"
	class="space-y-6"
	use:enhance={() => {
		pending = true;
		error = null;
		return async ({ result, update }) => {
			// update() would swap a thrown error (e.g. a 403) for the error page;
			// keep the section and say what went wrong instead.
			if (result.type === 'error') {
				pending = false;
				error = result.error?.message ?? 'Could not save settings';
				return;
			}
			await update({ reset: false });
			pending = false;
			if (result.type === 'success') {
				// the reloaded settings are the new baseline; drop any edit that
				// normalized to the same value (for example "10.0" saved as 10)
				draft.reset();
				toast.success('Settings saved');
			} else if (result.type === 'failure') {
				error = (result.data?.message as string | undefined) ?? 'Could not save settings';
			}
		};
	}}
>
	<!-- A disabled fieldset disables every control inside, Switch buttons included. -->
	<fieldset disabled={readonly || pending} class="space-y-6">
		{@render children()}
	</fieldset>
	<FormError message={error} />
	{#if readonly}
		<p class="text-xs text-muted-foreground">Only admins can change settings.</p>
	{:else}
		<SaveBar dirty={draft.dirty} {pending} onDiscard={discard} />
	{/if}
</form>
