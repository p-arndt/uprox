<script lang="ts">
	import type { Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import FormError from '#lib/components/form/form-error.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import UnsavedGuard from '#lib/features/limits/unsaved-guard.svelte';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';

	// One settings section: its fields, "Save", and "Saved" until something changes again.
	let {
		action,
		values,
		validate,
		children
	}: {
		/** form action, e.g. '?/alerts' */
		action: string;
		/** what the fields hold; compared with what was last saved */
		values: Record<string, string | number | boolean>;
		validate?: () => Record<string, string | undefined>;
		/** receives the errors by field name */
		children: Snippet<[errors: Record<string, string | undefined>]>;
	} = $props();

	const form = new FormState();
	const current = $derived(JSON.stringify(values));
	// svelte-ignore state_referenced_locally
	let stored = $state(current);
	let saved = $state(false);
	const dirty = $derived(current !== stored);
</script>

<form
	method="post"
	{action}
	novalidate
	class="@container/limits"
	use:enhance={(input) => {
		const sent = current;
		return form.submit({
			validate,
			onSuccess: () => {
				stored = sent;
				saved = true;
			}
		})(input);
	}}
>
	{@render children(form.errors)}
	<!-- In the column of the controls. It never goes away, so nothing below it moves. -->
	<div class="grid gap-x-10 @2xl/limits:grid-cols-[17rem_minmax(0,1fr)] @4xl/limits:grid-cols-2">
		<div class="grid gap-3 @2xl/limits:col-start-2">
			<FormError message={form.message} />
			<div class="flex items-center gap-3 [&_[data-slot=button]]:border-edge">
				<SubmitButton variant="outline" pending={form.pending} disabled={!dirty}>
					{m.settings_save()}
				</SubmitButton>
				<p role="status" class="text-muted-foreground">
					{saved && !dirty ? m.settings_saved() : ''}
				</p>
			</div>
		</div>
	</div>
</form>
<UnsavedGuard {dirty} />
