<script lang="ts">
	import FormField from '#lib/components/form/form-field.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import type { ProviderInfo } from './connections';
	import { m } from '#lib/paraglide/messages.js';

	// Submits `key`, or `user` and `password` for a provider behind basic auth.
	let {
		provider,
		hint,
		error,
		userError
	}: {
		provider: ProviderInfo;
		hint?: string;
		error?: string | null;
		userError?: string | null;
	} = $props();

	let shown = $state(false);
	let user = $state('');
	let value = $state('');
</script>

{#snippet secret(name: string, control: Record<string, unknown>)}
	<div class="relative">
		<Input
			{...control}
			{name}
			bind:value
			type={shown ? 'text' : 'password'}
			autocomplete="off"
			spellcheck={false}
			class="pr-16 font-mono"
		/>
		<Button
			variant="ghost"
			size="sm"
			class="absolute inset-y-0.5 right-0.5 text-muted-foreground pointer-coarse:inset-y-0"
			aria-pressed={shown}
			aria-label={name === 'key' ? m.connections_show_api_key() : m.connections_show_password()}
			onclick={() => (shown = !shown)}
		>
			{shown ? m.connections_hide() : m.connections_show()}
		</Button>
	</div>
{/snippet}

{#if provider.optionalAuth}
	<div class="grid gap-5 sm:grid-cols-2 sm:gap-3">
		<FormField label={m.connections_user()} optional error={userError}>
			{#snippet children(control)}
				<Input {...control} name="user" bind:value={user} autocomplete="off" spellcheck={false} />
			{/snippet}
		</FormField>
		<FormField label={m.connections_password()} optional {hint} {error}>
			{#snippet children(control)}{@render secret('password', { ...control })}{/snippet}
		</FormField>
	</div>
{:else}
	<FormField label={m.connections_api_key()} {hint} {error}>
		{#snippet children(control)}{@render secret('key', { ...control })}{/snippet}
	</FormField>
{/if}
