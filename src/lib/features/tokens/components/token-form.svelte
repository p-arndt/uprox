<script lang="ts" module>
	import type { InlineLimitValues } from '#lib/features/templates/inline-limits.ts';
	export interface TokenFormValues extends InlineLimitValues {
		id?: string;
		name: string;
		scopes: string[];
		/** owning project; '' = let the server use the Default project */
		projectId?: string;
		/** the environment the token files under; '' = the project's default one */
		environmentId?: string;
	}

	/** A live environment of some project, as the environment picker lists it. */
	export type EnvironmentOption = ParentLayerRow & {
		name: string;
		projectId: string;
		isDefault: boolean;
	};
</script>

<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import InlineLimitsFields from '#lib/features/templates/components/inline-limits-fields.svelte';
	import ScopePicker from '#lib/features/tokens/components/scope-picker.svelte';
	import FieldLabel from '#lib/components/form/field-label.svelte';
	import FormError from '#lib/components/form/form-error.svelte';
	import SelectField from '#lib/components/form/select-field.svelte';
	import ProjectPicker from './project-picker.svelte';
	import {
		DEFAULT_PROJECT_NAME,
		SANDBOX_CHOICE,
		SANDBOX_CHOICE_LABEL,
		defaultProjectForTeam
	} from '#lib/features/tokens/token-helpers.ts';
	import {
		inheritedForTokenForm,
		type InstanceDefaults,
		type ParentLayerRow,
		type ProjectLayerRow
	} from '#lib/features/templates/effective-config.ts';
	import type { InlineLimitRow } from '#lib/features/templates/inline-limits.ts';

	let {
		action,
		submitLabel,
		pendingLabel,
		idPrefix,
		values,
		templates,
		providers,
		projects = [],
		teams = [],
		environments = [],
		canCreateProject = false,
		defaults,
		modelSuggestions = [],
		resetOnSuccess = false,
		message,
		topFields,
		afterProjectFields,
		advancedFields,
		sandboxDays,
		onSandboxChange
	}: {
		action: string;
		submitLabel: string;
		/** submit label while the request runs, e.g. "Creating…" */
		pendingLabel: string;
		/** prefixes field ids so create & edit forms don't collide in the DOM */
		idPrefix: string;
		values: TokenFormValues;
		/** saved templates for the "Apply template" menu */
		templates: (InlineLimitRow & { id: string; name: string })[];
		providers: { id: string; label: string }[];
		/** projects the token can belong to; empty hides the picker entirely */
		projects?: (ProjectLayerRow & { name: string; createdAt?: Date | string })[];
		/** the org's teams, named in the scope breadcrumb; teams without projects are skipped */
		teams?: { id: string; name: string }[];
		/** every live environment of the listed projects; the picker shows the chosen project's */
		environments?: EnvironmentOption[];
		/** offer creating a project from the picker (projects:manage) */
		canCreateProject?: boolean;
		/** instance defaults; omitted = blank fields show a bare "inherit" */
		defaults?: InstanceDefaults;
		/** known model ids offered while typing an allowlist pattern */
		modelSuggestions?: string[];
		resetOnSuccess?: boolean;
		/** server-side validation message, shown above the submit button */
		message?: string;
		/** fields rendered above the name */
		topFields?: Snippet;
		/** always-visible fields rendered right after the project picker (e.g. the expiry picker) */
		afterProjectFields?: Snippet;
		/** fields appended to the collapsed Advanced section (e.g. the re-copy switch) */
		advancedFields?: Snippet;
		/** the sandbox lifetime in days; set when the caller may file tokens in their sandbox */
		sandboxDays?: number;
		/** told whenever the form switches between the sandbox and a project */
		onSandboxChange?: (sandbox: boolean) => void;
	} = $props();

	// seeded once from the prop; the edit dialog remounts this form per token
	// (keyed on id), so re-seeding happens naturally on mount
	let projectId = $state(untrack(() => values.projectId ?? ''));
	let environmentId = $state(untrack(() => values.environmentId ?? ''));

	const id = (field: string) => `${idPrefix}-${field}`;
	// blocks a second submit while the first is in flight (no double-created tokens)
	let pending = $state(false);
	const projectEnvironments = $derived(
		environments
			.filter((e) => e.projectId === projectId)
			.sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
	);

	// The scope breadcrumb is Team / Project / Environment. The team only narrows
	// the project list; the saved value is still the project id.
	const teamOptions = $derived.by(() => {
		const named = teams
			.filter((t) => projects.some((p) => p.teamId === t.id))
			.map((t) => ({ value: t.id, label: t.name }));
		return sandboxDays !== undefined
			? [{ value: SANDBOX_CHOICE, label: SANDBOX_CHOICE_LABEL }, ...named]
			: named;
	});
	const teamChoice = $derived.by(() => {
		if (projectId === SANDBOX_CHOICE) return SANDBOX_CHOICE;
		const current =
			projects.find((p) => p.id === projectId) ??
			(projectId === '' ? projects.find((p) => p.name === DEFAULT_PROJECT_NAME) : undefined);
		if (current?.teamId) return current.teamId;
		// no project chosen yet: fall back to a real team, never to the sandbox
		return (
			teamOptions.find((o) => o.value !== SANDBOX_CHOICE)?.value ?? teamOptions[0]?.value ?? ''
		);
	});
	const showTeamSelect = $derived(teamOptions.length > 1);
	const isSandboxChoice = $derived(projectId === SANDBOX_CHOICE);
	const projectsInTeam = $derived(
		teamOptions.length === 0 ? projects : projects.filter((p) => p.teamId === teamChoice)
	);
	const teamLabel = (value: string) =>
		value === SANDBOX_CHOICE
			? SANDBOX_CHOICE_LABEL
			: (teams.find((t) => t.id === value)?.name ?? 'Team');

	function chooseTeam(value: string) {
		if (value === SANDBOX_CHOICE) {
			projectId = SANDBOX_CHOICE;
			return;
		}
		projectId = defaultProjectForTeam(projects, value)?.id ?? '';
	}
	const defaultEnvironmentId = $derived(
		(projectEnvironments.find((e) => e.isDefault) ?? projectEnvironments[0])?.id ?? ''
	);
	$effect(() => {
		onSandboxChange?.(projectId === SANDBOX_CHOICE);
	});
	// switching project moves the token to that project's default environment
	$effect(() => {
		if (!projectEnvironments.some((e) => e.id === environmentId)) {
			environmentId = defaultEnvironmentId;
		}
	});
	// follows the selects live, so switching project or environment updates the placeholders
	const inherited = $derived(
		defaults &&
			inheritedForTokenForm({
				projectId,
				environmentId,
				projects,
				environments,
				defaults
			})
	);
</script>

<form
	method="post"
	{action}
	class="space-y-4"
	use:enhance={() => {
		pending = true;
		return async ({ update }) => {
			try {
				await update({ reset: resetOnSuccess });
			} finally {
				pending = false;
			}
		};
	}}
>
	{#if values.id}
		<input type="hidden" name="id" value={values.id} />
	{/if}

	{@render topFields?.()}

	<div class="space-y-2">
		<Label for={id('name')}>Token name</Label>
		<Input id={id('name')} name="name" placeholder="production" value={values.name} required />
	</div>

	{#if projects.length > 0 || canCreateProject || sandboxDays !== undefined}
		<div class="space-y-2">
			<FieldLabel
				label="Scope"
				hint="Where this token lives: team, project and environment. Its limits apply on top of each level's."
			/>
			<div class="flex flex-wrap items-center gap-1.5">
				{#if showTeamSelect}
					<Label for={id('team')} class="sr-only">Team</Label>
					<Select.Root type="single" value={teamChoice} onValueChange={chooseTeam}>
						<Select.Trigger id={id('team')} size="sm" class="max-w-44 rounded-lg">
							{teamLabel(teamChoice)}
						</Select.Trigger>
						<Select.Content>
							{#each teamOptions as o (o.value)}
								<Select.Item value={o.value} label={o.label}>{o.label}</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
					<span class="text-muted-foreground" aria-hidden="true">/</span>
				{/if}
				{#if isSandboxChoice}
					<input type="hidden" name="projectId" value={SANDBOX_CHOICE} />
					<span class="inline-flex h-8 items-center rounded-lg border px-3 text-sm">
						{SANDBOX_CHOICE_LABEL}
					</span>
				{:else}
					<Label for={id('projectId')} class="sr-only">Project</Label>
					<div class="min-w-0 flex-1 basis-40">
						<ProjectPicker
							id={id('projectId')}
							name="projectId"
							bind:value={projectId}
							projects={projectsInTeam}
							canCreate={canCreateProject}
							fallbackDefault={!showTeamSelect}
						/>
					</div>
				{/if}
				{#if projectEnvironments.length > 0}
					<span class="text-muted-foreground" aria-hidden="true">/</span>
					<Label for={id('environmentId')} class="sr-only">Environment</Label>
					<SelectField
						id={id('environmentId')}
						name="environmentId"
						bind:value={environmentId}
						class="w-auto max-w-44 rounded-lg"
						options={projectEnvironments.map((e) => ({
							value: e.id,
							label: e.isDefault ? `${e.name} (default)` : e.name
						}))}
					/>
				{/if}
			</div>
			{#if projectEnvironments.length > 0}
				<p class="text-xs text-muted-foreground">
					The environment has its own limits and budget, applied on top of the project's.
				</p>
			{/if}
		</div>
	{/if}

	{@render afterProjectFields?.()}

	<Separator />

	<div class="space-y-2">
		<FieldLabel
			label="Endpoint access"
			hint="Which gateway endpoints this token may call. Provider and model limits live under Access."
		/>
		<ScopePicker idPrefix={id('scope')} selected={values.scopes} />
	</div>

	<InlineLimitsFields
		{providers}
		{values}
		{templates}
		{inherited}
		{modelSuggestions}
		idPrefix={id('inline')}
		scope="token"
	>
		{#snippet advanced()}
			{@render advancedFields?.()}
		{/snippet}
	</InlineLimitsFields>

	<FormError {message} />

	<Dialog.Footer>
		<Button type="submit" disabled={pending}>{pending ? pendingLabel : submitLabel}</Button>
	</Dialog.Footer>
</form>
