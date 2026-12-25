<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import DisclosureSection from '#lib/components/form/disclosure-section.svelte';
	import FormError from '#lib/components/form/form-error.svelte';
	import FormField from '#lib/components/form/form-field.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { settled } from '#lib/features/connect/settled.svelte.ts';
	import LimitsEditor from '#lib/features/limits/limits-editor.svelte';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';
	import { endpointSelectionError, type EndpointBundleId } from '#lib/scopes.ts';
	import EndpointField from './endpoint-field.svelte';
	import EnvironmentField from './environment-field.svelte';
	import ExpiryField from './expiry-field.svelte';
	import ProjectField from './project-field.svelte';
	import ProjectLimits from './project-limits.svelte';
	import SwitchRow from './switch-row.svelte';
	import TokenCreated from './token-created.svelte';
	import {
		advancedSummary,
		DEFAULT_ENVIRONMENT,
		limitLevels,
		type TokenDefaults,
		type TokenProject,
		type TokenSecret
	} from './token-form';

	let {
		projects,
		defaults,
		inline = false,
		reminders = 0,
		oncreated,
		oncopied,
		oncancel,
		ondone
	}: {
		/** those the user may create tokens in */
		projects: TokenProject[];
		defaults: TokenDefaults;
		/** part of a page instead of a dialog */
		inline?: boolean;
		/** see TokenCreated */
		reminders?: number;
		/** right after the token exists; its secret is on screen from now on */
		oncreated?: (token: { id: string; name: string; recopyable: boolean }) => void;
		oncopied?: () => void;
		oncancel?: () => void;
		ondone?: () => void;
	} = $props();

	const NO_LIMITS = {
		allowedConnections: null,
		allowedModels: null,
		dailyBudgetUsd: null,
		monthlyBudgetUsd: null,
		requestsPerMinute: null,
		cacheTtlSeconds: null
	};

	const form = new FormState();
	const initial = untrack(() => defaults);

	let name = $state('');
	let projectId = $state(
		untrack(() => {
			const asked = projects.find((p) => p.id === initial.projectId);
			return asked?.id ?? (projects.length === 1 ? projects[0]!.id : '');
		})
	);
	let expires = $state('never');
	let expiresOn = $state('');
	let bundle = $state<EndpointBundleId>('all');
	let endpoints = $state<string[]>([]);
	let environment = $state(DEFAULT_ENVIRONMENT);
	let recopyable = $state(initial.recopyable);
	let limits = $state(m.limits_summary_none());

	let advanced = $state(false);
	let limitsOpen = $state(false);
	let element = $state<HTMLFormElement | null>(null);
	let created = $state.raw<(TokenSecret & { recopyable: boolean }) | null>(null);

	const editor = settled(() => defaults.limits);
	const showTeams = $derived<boolean>(page.data.showTeams);
	const project = $derived(projects.find((p) => p.id === projectId));
	const summary = $derived(
		advancedSummary({ expires, expiresOn, bundle, endpoints, environment, limits })
	);
	const LIMIT_FIELDS = Object.keys(NO_LIMITS);

	const nameProblem = () => (name.trim() ? undefined : m.tokens_enter_name());

	function validate() {
		const errors = {
			name: nameProblem(),
			projectId: projectId ? undefined : m.tokens_choose_project(),
			expiresAt: expires === 'date' && !expiresOn ? m.tokens_choose_date() : undefined,
			endpoints: endpointSelectionError(bundle === 'custom' ? 'selected' : 'all', endpoints)
		};
		reveal(Object.entries(errors).flatMap(([field, problem]) => (problem ? [field] : [])));
		return errors;
	}

	/** Opens the sections that hide a problem, then moves to the first one. */
	async function reveal(fields: string[]) {
		if (fields.length === 0) return;
		const inLimits = fields.some((f) => LIMIT_FIELDS.includes(f));
		if (inLimits) limitsOpen = true;
		if (inLimits || fields.some((f) => ['expiresAt', 'endpoints', 'environment'].includes(f))) {
			advanced = true;
		}
		await tick();
		element?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
	}

	// The answer of the server arrives while the button still shows progress.
	let wasPending = false;
	$effect(() => {
		const pending = form.pending;
		if (wasPending && !pending) {
			const failed = untrack(() => Object.entries(form.errors).filter(([, problem]) => problem));
			void reveal(failed.map(([field]) => field));
		}
		wasPending = pending;
	});

	const limitError = $derived.by(() => {
		const [field, message] =
			Object.entries(form.errors).find(([key, problem]) => problem && LIMIT_FIELDS.includes(key)) ??
			[];
		return field ? { field, message } : null;
	});

	async function onSuccess(data: Record<string, unknown>) {
		created = { ...(data.token as TokenSecret), recopyable };
		oncreated?.({ id: created.id, name: created.name, recopyable });
		await refreshAll();
	}
</script>

{#if created}
	<TokenCreated
		token={created}
		title={m.tokens_created_title()}
		recopyable={created.recopyable}
		connect={defaults.connect}
		{inline}
		{reminders}
		{oncopied}
		{ondone}
	/>
{:else}
	<form
		bind:this={element}
		method="post"
		action="/app/tokens?/create"
		class="grid min-w-0 gap-5"
		novalidate
		use:enhance={form.submit({ validate, onSuccess })}
	>
		{#if !inline}
			<Dialog.Title class="pr-8 text-base leading-6 font-semibold">
				{m.tokens_new_title()}
			</Dialog.Title>
		{/if}
		<FormField label={m.tokens_label_name()} error={form.errors.name}>
			{#snippet children(control)}
				<Input
					{...control}
					name="name"
					bind:value={name}
					placeholder={m.tokens_name_placeholder()}
					maxlength={100}
					autocomplete="off"
					data-1p-ignore
					onblur={() => name && form.set('name', nameProblem())}
					oninput={() => form.errors.name && form.set('name', nameProblem())}
				/>
			{/snippet}
		</FormField>
		{#if page.data.showProjects}
			<ProjectField
				bind:value={projectId}
				{projects}
				{showTeams}
				error={projectId ? undefined : form.errors.projectId}
			/>
		{:else}
			<input type="hidden" name="projectId" value={projectId} />
		{/if}

		<div>
			<DisclosureSection title={m.tokens_advanced()} bind:open={advanced}>
				<ExpiryField bind:value={expires} bind:day={expiresOn} error={form.errors.expiresAt} />
				<EndpointField bind:bundle bind:selected={endpoints} error={form.errors.endpoints} />
				<EnvironmentField
					bind:value={environment}
					environments={defaults.environments}
					error={form.errors.environment}
				/>
				<input type="hidden" name="recopyableField" value="1" />
				<SwitchRow
					name="recopyable"
					label={m.tokens_recopyable_label()}
					hint={m.tokens_recopyable_hint()}
					bind:checked={recopyable}
				/>
				{#if project?.parents && editor.current}
					<DisclosureSection
						title={m.tokens_limits_title()}
						summary={limits}
						bind:open={limitsOpen}
					>
						<LimitsEditor
							embedded
							level="token"
							limits={NO_LIMITS}
							parents={project.parents}
							connections={editor.current.connections}
							models={editor.current.models}
							aliases={editor.current.aliases}
							error={limitError}
							bind:summary={limits}
							onInvalid={() => {
								advanced = true;
								limitsOpen = true;
							}}
						/>
					</DisclosureSection>
				{:else if project && !project.parents}
					<div class="grid gap-3">
						<div>
							<p class="font-medium">{m.tokens_limits_title()}</p>
							<p class="mt-0.5 text-muted-foreground">
								{m.tokens_limits_come_from({ levels: limitLevels(showTeams) })}
							</p>
						</div>
						{#if advanced}<ProjectLimits projectId={project.id} teamId={project.teamId} />{/if}
					</div>
				{/if}
			</DisclosureSection>
			{#if !advanced}<p class="mt-2 text-muted-foreground">{summary}</p>{/if}
		</div>

		<FormError message={form.message} />
		<div class="flex flex-wrap justify-end gap-2">
			{#if oncancel}
				<Button variant="outline" class="border-edge" onclick={oncancel}>
					{m.tokens_cancel()}
				</Button>
			{/if}
			<SubmitButton pending={form.pending}>{m.tokens_create_button()}</SubmitButton>
		</div>
	</form>
{/if}
