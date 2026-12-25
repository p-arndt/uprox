<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import type { Snippet } from 'svelte';
	import { Button, type ButtonVariant } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';

	let {
		pending = false,
		variant = 'default',
		disabled = false,
		danger = false,
		children
	}: {
		/** keeps the width and the focus while the request runs */
		pending?: boolean;
		variant?: ButtonVariant;
		disabled?: boolean;
		/** the button deletes or revokes something */
		danger?: boolean;
		children: Snippet;
	} = $props();
</script>

<Button
	type="submit"
	{variant}
	{disabled}
	aria-disabled={pending}
	onmousedown={(event) => {
		// A field that validates on blur would change its error line now, move this
		// button from under the pointer and swallow the click.
		event.preventDefault();
	}}
	onclick={(event) => pending && event.preventDefault()}
	class="relative aria-disabled:cursor-progress {danger
		? 'bg-destructive text-destructive-foreground hover:bg-destructive/85'
		: ''}"
>
	<span class={pending ? 'opacity-0' : ''}>{@render children()}</span>
	{#if pending}
		<span class="absolute inset-0 grid place-items-center">
			<Spinner aria-label={m.submit_button_working()} class="stroke-current" />
		</span>
	{/if}
</Button>
