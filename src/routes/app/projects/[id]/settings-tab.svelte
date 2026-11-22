<script lang="ts">
	import { enhance } from '$app/forms';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import ConfirmAction from '#lib/components/form/confirm-action.svelte';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import EnvironmentsSection from './environments-section.svelte';
	import { deleteProjectDescription, projectTypeLabel } from '../project-display';
	import type { PageData } from './$types';

	type Project = PageData['project'];
	type Environment = PageData['environments'][number];

	let {
		project,
		teamName,
		environments,
		activeTokens,
		canManage,
		templates,
		providers,
		providerSecrets,
		defaults,
		modelSuggestions,
		form,
		onEditProject
	}: {
		project: Project;
		teamName: string | null;
		environments: Environment[];
		/** active tokens across all environments, for the delete warning */
		activeTokens: number;
		canManage: boolean;
		templates: PageData['templates'];
		providers: PageData['providers'];
		providerSecrets: PageData['providerSecrets'];
		defaults: PageData['defaults'];
		modelSuggestions: string[];
		form: { action?: string; message?: string | null; success?: boolean } | null | undefined;
		onEditProject: () => void;
	} = $props();

	// one hidden form per environment, submitted when its switch flips
	const logForms: Record<string, HTMLFormElement | undefined> = {};
</script>

<div class="space-y-6">
	<section class="space-y-4 tile p-5">
		<div class="flex flex-wrap items-start justify-between gap-3">
			<div class="space-y-1">
				<h2 class="text-sm font-medium">General</h2>
				<p class="text-sm text-muted-foreground">
					The name, type and team of this project. Its limits are on the Limits tab.
				</p>
			</div>
			{#if canManage}
				<Button variant="outline" size="sm" onclick={onEditProject}>
					<Pencil class="size-4" /> Edit project
				</Button>
			{/if}
		</div>
		<dl class="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
			<div>
				<dt class="text-muted-foreground">Name</dt>
				<dd class="font-medium">{project.name}</dd>
			</div>
			<div>
				<dt class="text-muted-foreground">Type</dt>
				<dd class="font-medium">{projectTypeLabel(project.type)}</dd>
			</div>
			<div>
				<dt class="text-muted-foreground">Team</dt>
				<dd class="font-medium">{project.type === 'sandbox' ? 'Sandbox' : (teamName ?? 'None')}</dd>
			</div>
			<div>
				<dt class="text-muted-foreground">Description</dt>
				<dd class="font-medium break-words">{project.description || '—'}</dd>
			</div>
		</dl>
	</section>

	<EnvironmentsSection
		{environments}
		{project}
		{templates}
		{providers}
		secretOptions={providerSecrets}
		{defaults}
		{modelSuggestions}
		{canManage}
		{form}
	/>

	<section class="space-y-3 tile p-5">
		<div class="space-y-1">
			<h2 class="text-sm font-medium">Request bodies</h2>
			<p class="text-sm text-muted-foreground">
				Store prompts and responses for an environment. Off by default; metadata is always logged.
			</p>
			<p class="text-xs text-muted-foreground">
				Coming soon: stored bodies. For now the switch only saves the flag.
			</p>
		</div>
		<ul class="divide-y">
			{#each environments as env (env.id)}
				<li>
					<form
						bind:this={logForms[env.id]}
						method="post"
						action="?/setLogBodies"
						use:enhance
						class="flex items-center justify-between gap-4 py-3"
					>
						<input type="hidden" name="id" value={env.id} />
						<input type="hidden" name="logBodies" value={String(!env.logBodies)} />
						<div class="min-w-0">
							<p class="font-medium">{env.name}</p>
							<p class="mono-data text-xs text-muted-foreground">{env.slug}</p>
						</div>
						<Switch
							checked={env.logBodies}
							disabled={!canManage}
							aria-label="Log request bodies for {env.name}"
							onCheckedChange={() => logForms[env.id]?.requestSubmit()}
						/>
					</form>
				</li>
			{/each}
		</ul>
	</section>

	<section class="space-y-3 tile border-destructive/40 p-5">
		<div class="space-y-1">
			<h2 class="text-sm font-medium">Danger zone</h2>
			<p class="text-sm text-muted-foreground">
				Deleting the project retires all of its environments and revokes their tokens.
			</p>
		</div>
		{#if canManage}
			<ConfirmAction
				action="?/deleteProject"
				title={`Delete “${project.name}”?`}
				description={deleteProjectDescription(activeTokens, project.name)}
				actionLabel="Delete project"
			>
				{#snippet trigger({ props })}
					<Button {...props} variant="destructive">
						<Trash2 class="size-4" /> Delete project
					</Button>
				{/snippet}
			</ConfirmAction>
		{/if}
	</section>
</div>
