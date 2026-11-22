<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import FormError from '#lib/components/form/form-error.svelte';
	import InlineLimitsFields from '#lib/features/templates/components/inline-limits-fields.svelte';
	import SelectField from '#lib/components/form/select-field.svelte';
	import type { InlineLimitRow, InlineLimitValues } from '#lib/features/templates/inline-limits.ts';
	import {
		inheritedForProjectForm,
		type InstanceDefaults
	} from '#lib/features/templates/effective-config.ts';
	import { PROJECT_TYPE_OPTIONS } from './project-display';

	export interface ProjectFormValues extends InlineLimitValues {
		id?: string;
		name: string;
		type: string;
		description: string;
		/** '' = the caller's default team (only sent when the team picker is shown) */
		teamId?: string;
	}

	let {
		action,
		submitLabel,
		idPrefix,
		values,
		templates,
		providers,
		teams = [],
		manageableTeamIds = [],
		defaults,
		modelSuggestions = [],
		message,
		resetOnSuccess = false,
		sandbox = false
	}: {
		action: string;
		submitLabel: string;
		/** prefixes field ids so create & edit forms don't collide in the DOM */
		idPrefix: string;
		values: ProjectFormValues;
		/** saved templates for the "Apply template" menu */
		templates: (InlineLimitRow & { id: string; name: string })[];
		providers: { id: string; label: string }[];
		/** the teams the caller can see; the picker appears only when there is a choice */
		teams?: { id: string; name: string }[];
		/** the subset of teams the caller may put projects in */
		manageableTeamIds?: string[];
		/** instance defaults; omitted = blank fields show a bare "inherit" */
		defaults?: InstanceDefaults;
		/** known model ids offered while typing an allowlist pattern */
		modelSuggestions?: string[];
		/** a personal sandbox: it has no team and a fixed type, so those fields stay hidden */
		sandbox?: boolean;
		/** the server's error for this form's last submit, shown above the submit button */
		message?: string | null;
		resetOnSuccess?: boolean;
	} = $props();

	const id = (field: string) => `${idPrefix}-${field}`;

	// Selects need their own state; the edit dialog remounts this form per project
	// (keyed on id), so re-seeding from the prop happens naturally on mount.
	let type = $state(untrack(() => values.type));
	let teamId = $state(untrack(() => values.teamId ?? ''));
	const teamOptions = $derived(
		teams
			.filter((t) => manageableTeamIds.includes(t.id) || values.id !== undefined)
			.map((t) => ({ value: t.id, label: t.name }))
	);

	const inherited = $derived(defaults && inheritedForProjectForm({ defaults }));

	let pending = $state(false);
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

	<div class="space-y-2">
		<Label for={id('name')}>Name</Label>
		<Input id={id('name')} name="name" placeholder="support-agent" value={values.name} required />
	</div>

	<div class="grid grid-cols-1 gap-4 sm:grid-cols-[10rem_1fr]">
		{#if !sandbox}
			<div class="space-y-2">
				<Label for={id('type')}>Type</Label>
				<SelectField id={id('type')} name="type" bind:value={type} options={PROJECT_TYPE_OPTIONS} />
			</div>
		{/if}
		<div class="space-y-2">
			<Label for={id('description')}>Description</Label>
			<Input
				id={id('description')}
				name="description"
				placeholder="Optional"
				value={values.description}
			/>
		</div>
	</div>

	{#if !sandbox && teams.length > 1 && teamOptions.length > 0}
		<div class="space-y-2">
			<Label for={id('teamId')}>Team</Label>
			<SelectField id={id('teamId')} name="teamId" bind:value={teamId} options={teamOptions} />
			<p class="text-xs text-muted-foreground">
				The team owns the project: its budget, limits and members apply to it.
			</p>
		</div>
	{/if}

	<Separator />

	<InlineLimitsFields
		{modelSuggestions}
		{providers}
		{values}
		{templates}
		{inherited}
		idPrefix={id('inline')}
		scope="project"
	/>

	<FormError {message} />

	<Dialog.Footer>
		<Button type="submit" disabled={pending}>
			{#if pending}<Spinner />{/if}
			{submitLabel}
		</Button>
	</Dialog.Footer>
</form>
