<script lang="ts">
	import FormField from '$lib/components/form/form-field.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';

	let {
		value = $bindable(''),
		autocomplete,
		hint,
		error,
		onblur
	}: {
		value?: string;
		autocomplete: 'current-password' | 'new-password';
		hint?: string;
		error?: string;
		onblur?: () => void;
	} = $props();

	let shown = $state(false);
</script>

<FormField label="Password" {hint} {error}>
	{#snippet children(control)}
		<div class="relative">
			<Input
				{...control}
				name="password"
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
				aria-label={shown ? 'Hide password' : 'Show password'}
				onclick={() => (shown = !shown)}
			>
				{shown ? 'Hide' : 'Show'}
			</Button>
		</div>
	{/snippet}
</FormField>
