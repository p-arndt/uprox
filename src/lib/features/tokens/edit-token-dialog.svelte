<script lang="ts">
	import { untrack } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import FormError from '#lib/components/form/form-error.svelte';
	import FormField from '#lib/components/form/form-field.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';
	import { can } from '#lib/permissions.ts';
	import { bundleForEndpoints, endpointSelectionError } from '#lib/scopes.ts';
	import EndpointField from './endpoint-field.svelte';
	import EnvironmentField from './environment-field.svelte';
	import ExpiryField from './expiry-field.svelte';
	import ProjectField from './project-field.svelte';
	import SwitchRow from './switch-row.svelte';
	import { expiryOptions, formatDay, type TokenProject } from './token-form';
	import type { TokenRow } from './tokens';

	// Mounted per opening, so the fields start from the token as it is now.
	let {
		token,
		projects,
		environments,
		onclose
	}: {
		token: TokenRow;
		projects: TokenProject[];
		environments: string[];
		onclose: () => void;
	} = $props();

	const form = new FormState();
	const start = untrack(() => token);
	let name = $state(start.name);
	let projectId = $state(start.projectId);
	let environment = $state(start.environment);
	let expires = $state(start.expiresAt ? 'keep' : 'never');
	let expiresOn = $state('');
	let bundle = $state(bundleForEndpoints(start.endpoints));
	let endpoints = $state([...start.endpoints]);
	let showAgain = $state(start.recopyable);

	const expiries = start.expiresAt
		? [
				{
					value: 'keep',
					label: m.tokens_expiry_keep({
						day: formatDay(start.expiresAt.toISOString().slice(0, 10))
					})
				},
				...expiryOptions()
			]
		: expiryOptions();

	// Someone who may only change their own tokens can move them where the same holds.
	const targets = $derived(
		projects.filter((p) => {
			const scope = { type: 'project', projectId: p.id, teamId: p.teamId } as const;
			return (
				p.id === start.projectId ||
				can(page.data.bindings, 'tokens.write.any', scope) ||
				start.createdByUserId === page.data.user.id
			);
		})
	);
	const target = $derived(targets.find((p) => p.id === projectId));
	const nameProblem = () => (name.trim() ? undefined : m.tokens_enter_name());

	const validate = () => ({
		name: nameProblem(),
		expiresAt: expires === 'date' && !expiresOn ? m.tokens_choose_date() : undefined,
		endpoints: endpointSelectionError(bundle === 'custom' ? 'selected' : 'all', endpoints)
	});

	async function onSuccess() {
		await refreshAll();
		onclose();
	}
</script>

<Dialog.Title class="pr-8 text-base leading-6 font-semibold">
	{m.tokens_edit_title({ name: start.name })}
</Dialog.Title>
<form
	method="post"
	action="/app/tokens?/update"
	class="grid min-w-0 gap-5"
	novalidate
	use:enhance={form.submit({ validate, onSuccess })}
>
	<input type="hidden" name="id" value={start.id} />
	<FormField label={m.tokens_label_name()} error={form.errors.name}>
		{#snippet children(control)}
			<Input
				{...control}
				name="name"
				bind:value={name}
				maxlength={100}
				autocomplete="off"
				data-1p-ignore
				onblur={() => form.set('name', nameProblem())}
			/>
		{/snippet}
	</FormField>
	{#if page.data.showProjects}
		<ProjectField
			bind:value={projectId}
			projects={targets}
			showTeams={page.data.showTeams}
			error={form.errors.projectId}
			hint={target && projectId !== start.projectId
				? m.tokens_project_change_hint({ name: target.name })
				: undefined}
		/>
	{/if}
	<EnvironmentField bind:value={environment} {environments} error={form.errors.environment} />
	<ExpiryField
		bind:value={expires}
		bind:day={expiresOn}
		options={expiries}
		error={form.errors.expiresAt}
	/>
	<EndpointField bind:bundle bind:selected={endpoints} error={form.errors.endpoints} />
	{#if start.recopyable}
		<SwitchRow
			name="showAgain"
			label={m.tokens_recopyable_label()}
			hint={showAgain ? m.tokens_recopyable_kept() : m.tokens_recopyable_forget()}
			bind:checked={showAgain}
		/>
		{#if !showAgain}<input type="hidden" name="forget" value="true" />{/if}
	{/if}
	<FormError message={form.message} />
	<div class="flex flex-wrap justify-end gap-2">
		<Button variant="outline" class="border-edge" onclick={onclose}>{m.tokens_cancel()}</Button>
		<SubmitButton pending={form.pending}>{m.tokens_save_button()}</SubmitButton>
	</div>
</form>
