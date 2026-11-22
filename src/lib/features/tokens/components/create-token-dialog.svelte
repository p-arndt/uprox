<script lang="ts">
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import TokenForm, {
		type EnvironmentOption,
		type TokenFormValues
	} from '#lib/features/tokens/components/token-form.svelte';
	import { emptyInlineLimits } from '#lib/features/templates/inline-limits.ts';
	import SelectField from '#lib/components/form/select-field.svelte';
	import {
		defaultProjectForTeam,
		initialProjectId,
		sandboxExpiryOptions
	} from '#lib/features/tokens/token-helpers.ts';
	import type {
		InstanceDefaults,
		ProjectLayerRow
	} from '#lib/features/templates/effective-config.ts';
	import type { InlineLimitRow } from '#lib/features/templates/inline-limits.ts';

	let {
		open = $bindable(false),
		disabled = false,
		projects,
		teams = [],
		environments = [],
		canCreateProject = false,
		templates,
		providers,
		recopyDefault,
		projectId,
		teamId = null,
		environmentId = null,
		defaults,
		modelSuggestions = [],
		message,
		sandboxDays,
		teamToken = false
	}: {
		open?: boolean;
		disabled?: boolean;
		projects: (ProjectLayerRow & {
			name: string;
			createdAt?: Date | string;
			teamId?: string | null;
		})[];
		teams?: { id: string; name: string }[];
		environments?: EnvironmentOption[];
		canCreateProject?: boolean;
		templates: (InlineLimitRow & { id: string; name: string })[];
		providers: { id: string; label: string }[];
		recopyDefault: boolean;
		/** project to preselect (e.g. from the scope switcher); falls back to Default */
		projectId?: string | null;
		/** team to start in when no project is preselected: its Default project, else its first */
		teamId?: string | null;
		/** environment to preselect; ignored when the project has no such environment */
		environmentId?: string | null;
		/** instance defaults, so blank limit fields can show what they inherit */
		defaults?: InstanceDefaults;
		modelSuggestions?: string[];
		message?: string;
		/** the sandbox lifetime in days; set when the caller may file tokens in their sandbox */
		sandboxDays?: number;
		/** whether the caller may file tokens in a team's projects (not only their sandbox) */
		teamToken?: boolean;
	} = $props();

	let isSandbox = $state(false);
	let expiresInDays = $state('0');
	const standardExpiry = [
		{ value: '0', label: 'Never' },
		{ value: '30', label: 'In 30 days' },
		{ value: '90', label: 'In 90 days' },
		{ value: '365', label: 'In 1 year' }
	];
	const expiryOptions = $derived(
		isSandbox && sandboxDays !== undefined
			? sandboxExpiryOptions(standardExpiry, sandboxDays)
			: standardExpiry
	);
	// a sandbox token starts on its lifetime, since it cannot be "never"
	$effect(() => {
		if (!isSandbox || sandboxDays === undefined) return;
		if (!expiryOptions.some((o) => o.value === expiresInDays)) {
			expiresInDays = String(sandboxDays);
		}
	});
	// pre-checks the create-form "allow re-copying" box from the instance default
	let recopyable = $state(false);

	// the dialog content remounts on every open, so the form re-seeds from this
	const createValues: TokenFormValues = $derived({
		...emptyInlineLimits(),
		name: '',
		scopes: [],
		projectId: initialProjectId(
			projects,
			projectId ?? (teamId ? defaultProjectForTeam(projects, teamId)?.id : undefined),
			{
				sandbox: sandboxDays !== undefined,
				teamToken
			}
		),
		environmentId: environmentId ?? ''
	});

	// Seed the create-form checkbox from the instance default each time it opens.
	$effect(() => {
		if (open) recopyable = recopyDefault;
	});
</script>

<Dialog.Root bind:open>
	<Dialog.Trigger>
		{#snippet child({ props })}
			<Button {...props} {disabled}>+ New token</Button>
		{/snippet}
	</Dialog.Trigger>
	<Dialog.Content class="max-h-[88vh] overflow-y-auto sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>Create machine token</Dialog.Title>
			<Dialog.Description>
				{recopyable
					? 'The secret is stored encrypted, so you can reveal and copy it again later.'
					: 'The secret is shown once — store it safely.'}
			</Dialog.Description>
		</Dialog.Header>
		<TokenForm
			action="?/create"
			submitLabel="Create token"
			pendingLabel="Creating…"
			idPrefix="create"
			values={createValues}
			{templates}
			{providers}
			{projects}
			{teams}
			{environments}
			{canCreateProject}
			{defaults}
			{modelSuggestions}
			{sandboxDays}
			onSandboxChange={(sandbox) => (isSandbox = sandbox)}
			resetOnSuccess
			{message}
		>
			{#snippet afterProjectFields()}
				<div class="space-y-2">
					<Label for="expiresInDays">Expires</Label>
					<SelectField
						id="expiresInDays"
						name="expiresInDays"
						bind:value={expiresInDays}
						options={expiryOptions}
					/>
				</div>
			{/snippet}
			{#snippet advancedFields()}
				<input type="hidden" name="recopyable" value={String(recopyable)} />
				<div class="space-y-1.5 rounded-lg border p-3">
					<div class="flex items-center justify-between gap-4">
						<Label for="recopyable">Allow re-copying later</Label>
						<Switch id="recopyable" bind:checked={recopyable} />
					</div>
					<p class="text-xs text-muted-foreground">
						Stores the secret encrypted so you can reveal and copy it again from this page. Off
						keeps it hash-only — shown once, then unrecoverable (more secure).
					</p>
				</div>
			{/snippet}
		</TokenForm>
	</Dialog.Content>
</Dialog.Root>
