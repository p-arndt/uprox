<script lang="ts">
	import FormField from '#lib/components/form/form-field.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';

	let {
		value = $bindable(''),
		name = 'password',
		label = m.auth_password_label(),
		toggle = { show: m.auth_show_password(), hide: m.auth_hide_password() },
		autocomplete,
		hint,
		error,
		onblur
	}: {
		value?: string;
		/** the form field, e.g. 'currentPassword' when a page holds two */
		name?: string;
		label?: string;
		/** names the button that shows and hides the password, in the field's own words */
		toggle?: { show: string; hide: string };
		autocomplete: 'current-password' | 'new-password';
		hint?: string;
		error?: string;
		onblur?: () => void;
	} = $props();

	// The button names the field it belongs to, so a page with two fields is not ambiguous.
	let shown = $state(false);
</script>

<FormField {label} {hint} {error}>
	{#snippet children(control)}
		<div class="relative">
			<Input
				{...control}
				{name}
				type={shown ? 'text' : 'password'}
				bind:value
				{autocomplete}
				{onblur}
				autocapitalize="off"
				spellcheck={false}
				class="pr-16"
			/>
			<Button
				variant="ghost"
				size="xs"
				class="absolute top-1/2 right-1.5 -translate-y-1/2 text-muted-foreground active:not-aria-[haspopup]:-translate-y-1/2 pointer-coarse:right-0"
				aria-label={shown ? toggle.hide : toggle.show}
				onclick={() => (shown = !shown)}
			>
				{shown ? m.auth_hide() : m.auth_show()}
			</Button>
		</div>
	{/snippet}
</FormField>
