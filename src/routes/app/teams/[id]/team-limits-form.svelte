<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import FormError from '#lib/components/form/form-error.svelte';
	import SwitchField from '#lib/components/form/switch-field.svelte';
	import InlineLimitsFields from '#lib/features/templates/components/inline-limits-fields.svelte';
	import type { InlineLimitRow, InlineLimitValues } from '#lib/features/templates/inline-limits.ts';
	import type { InheritedLimits } from '#lib/features/templates/effective-config-view.ts';

	// The team's limits, the same fields a project takes, plus the two switches that
	// decide what plain members may do. Read-only (through the fieldset) for members.

	let {
		values,
		membersCanCreateTokens,
		membersCanManageProjects,
		providers,
		templates,
		modelSuggestions,
		inherited,
		canManage,
		message
	}: {
		values: InlineLimitValues;
		membersCanCreateTokens: boolean;
		membersCanManageProjects: boolean;
		providers: { id: string; label: string }[];
		templates: (InlineLimitRow & { id: string; name: string })[];
		modelSuggestions: string[];
		inherited: InheritedLimits;
		canManage: boolean;
		message?: string | null;
	} = $props();

	let tokensOn = $state(untrack(() => membersCanCreateTokens));
	let projectsOn = $state(untrack(() => membersCanManageProjects));
	let pending = $state(false);
</script>

<form
	method="post"
	action="?/updateLimits"
	class="space-y-6"
	use:enhance={() => {
		pending = true;
		return async ({ result, update }) => {
			pending = false;
			await update({ reset: false });
			if (result.type === 'success') toast.success('Team limits saved');
		};
	}}
>
	<!-- a disabled fieldset disables every control inside, so members see the values but cannot change them -->
	<fieldset disabled={!canManage} class="min-w-0 space-y-6 border-0 p-0">
		<div class="space-y-4">
			<div class="space-y-1">
				<h3 class="text-sm font-medium">Member permissions</h3>
				<p class="text-xs text-muted-foreground">
					Team admins can always do both. These apply to everyone else in the team.
				</p>
			</div>
			<div class="space-y-1.5">
				<SwitchField
					name="membersCanCreateTokens"
					label="Members can create tokens"
					bind:checked={tokensOn}
				/>
				<p class="text-xs text-muted-foreground">
					Members issue tokens in this team's projects and revoke the ones they created.
				</p>
			</div>
			<div class="space-y-1.5">
				<SwitchField
					name="membersCanManageProjects"
					label="Members can manage projects"
					bind:checked={projectsOn}
				/>
				<p class="text-xs text-muted-foreground">
					Members create, edit and delete projects in this team.
				</p>
			</div>
		</div>

		<InlineLimitsFields
			{providers}
			{values}
			{templates}
			{inherited}
			{modelSuggestions}
			idPrefix="team-limits"
			scope="team"
		/>
	</fieldset>

	<FormError {message} />

	{#if canManage}
		<div class="flex justify-end">
			<Button type="submit" disabled={pending}>
				{#if pending}<Spinner />{/if}
				Save limits
			</Button>
		</div>
	{/if}
</form>
