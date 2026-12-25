<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import FormError from '#lib/components/form/form-error.svelte';
	import FormField from '#lib/components/form/form-field.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { addressError, addressHint, movesHost, type ProviderInfo } from './connections';
	import { aroundSlot, SLOT } from '#lib/i18n.ts';
	import { m } from '#lib/paraglide/messages.js';
	import KeyFields from './key-fields.svelte';
	import { actionProblem, focusFirstError, postAction } from './post-action';
	import ResponsesSwitch from './responses-switch.svelte';

	let {
		connection,
		provider,
		aliasHref,
		onsaved,
		oncancel
	}: {
		connection: {
			id: string;
			label: string;
			slug: string;
			baseUrl: string | null;
			priority: number;
			nativeResponses: boolean;
			/** an alias that names this connection */
			alias: string | null;
		};
		provider: ProviderInfo;
		aliasHref: (alias: string) => string;
		/** `moved`: the connection points to another host now, so older tests say nothing */
		onsaved: (moved: boolean) => void;
		oncancel: () => void;
	} = $props();

	const [slugBefore, slugAfter] = $derived(aroundSlot(m.connections_slug_hint({ link: SLOT })));

	// Every translation names the old slug first.
	const [renamedBefore, renamedBetween, renamedAfter] = $derived(
		m.connections_slug_renamed({ old: SLOT, new: SLOT }).split(SLOT)
	);

	let form = $state<HTMLFormElement>();
	let label = $state(untrack(() => connection.label));
	let slug = $state(untrack(() => connection.slug));
	let address = $state(untrack(() => connection.baseUrl ?? ''));
	let priority = $state(untrack(() => String(connection.priority)));
	let pending = $state(false);
	let errors = $state<Record<string, string>>({});
	let formError = $state<string | null>(null);

	const moved = $derived(provider.requiresEndpoint && movesHost(connection.baseUrl, address));
	const renamed = $derived(slug.trim() !== connection.slug && slug.trim() !== '');

	async function showErrors(next: Record<string, string>) {
		errors = next;
		await tick();
		focusFirstError(form);
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (pending || !form) return;
		const data = new FormData(form);
		formError = null;
		const found: Record<string, string> = {};
		if (!label.trim()) found.label = m.connections_enter_label();
		const wrongAddress = addressError(provider, address);
		if (wrongAddress) found.baseUrl = wrongAddress;
		if (moved && !provider.optionalAuth && !String(data.get('key') ?? '').trim()) {
			found.key = m.connections_key_again();
		}
		if (Object.keys(found).length) return showErrors(found);
		errors = {};
		pending = true;
		const result = await postAction(`${resolve('/app/connections')}?/update`, data);
		pending = false;
		if (result.type === 'success') return onsaved(Boolean(moved));
		const problem = actionProblem(result);
		if (problem.field) await showErrors({ [problem.field]: problem.message });
		else formError = problem.message;
	}
</script>

{#snippet slugHint()}
	{#if renamed}
		{renamedBefore}<span class="font-mono">{connection.slug}/…</span>{renamedBetween}<span
			class="font-mono break-all"
		>
			{slug.trim()}/…
		</span>{renamedAfter}
	{:else}
		{slugBefore}<span class="font-mono break-all">{connection.slug}/model</span>{slugAfter}
	{/if}
{/snippet}

<form bind:this={form} class="grid min-w-0 grid-cols-1 gap-5" novalidate onsubmit={submit}>
	<input type="hidden" name="id" value={connection.id} />
	<FormField label={m.connections_label()} error={errors.label}>
		{#snippet children(control)}
			<Input {...control} name="label" bind:value={label} autocomplete="off" />
		{/snippet}
	</FormField>
	<div class="grid gap-1.5">
		<FormField label={m.connections_slug()} error={errors.slug} hint={slugHint}>
			{#snippet children(control)}
				<Input
					{...control}
					name="slug"
					bind:value={slug}
					autocomplete="off"
					spellcheck={false}
					class="font-mono"
				/>
			{/snippet}
		</FormField>
		{#if errors.slug && connection.alias}
			<!-- eslint-disable svelte/no-navigation-without-resolve -- the page passes a resolved path -->
			<a
				href={aliasHref(connection.alias)}
				class="inline-flex min-h-6 w-fit items-center text-primary underline-offset-4 hover:underline"
			>
				{m.connections_show_alias()}
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{/if}
	</div>
	{#if provider.requiresEndpoint}
		<FormField
			label={m.connections_address()}
			error={errors.baseUrl}
			hint={addressHint(provider.id)}
		>
			{#snippet children(control)}
				<Input
					{...control}
					name="baseUrl"
					type="url"
					bind:value={address}
					autocomplete="off"
					spellcheck={false}
				/>
			{/snippet}
		</FormField>
		{#if moved}
			<KeyFields
				{provider}
				hint={provider.optionalAuth ? m.connections_password_again() : m.connections_key_again()}
				error={errors.key}
				userError={errors.user}
			/>
		{/if}
	{/if}
	<FormField
		label={m.connections_priority()}
		error={errors.priority}
		hint={m.connections_priority_hint()}
	>
		{#snippet children(control)}
			<Input
				{...control}
				name="priority"
				bind:value={priority}
				inputmode="numeric"
				autocomplete="off"
				class="max-w-28 text-right tabular-nums"
			/>
		{/snippet}
	</FormField>
	{#if provider.configurableResponses}
		<ResponsesSwitch initial={connection.nativeResponses} />
	{/if}
	<FormError message={formError} />
	<div class="flex flex-wrap justify-end gap-2">
		<Button variant="outline" onclick={oncancel}>{m.connections_cancel()}</Button>
		<SubmitButton {pending}>{m.connections_save()}</SubmitButton>
	</div>
</form>
