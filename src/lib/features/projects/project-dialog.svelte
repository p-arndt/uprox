<script lang="ts">
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { enhance } from '$app/forms';
	import { goto, refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import DisclosureSection from '#lib/components/form/disclosure-section.svelte';
	import FormError from '#lib/components/form/form-error.svelte';
	import FormField from '#lib/components/form/form-field.svelte';
	import Combobox from '#lib/components/form/combobox.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { settled } from '#lib/features/connect/settled.svelte.ts';
	import type { ParentLimits } from '#lib/features/limits/limit-text.ts';
	import type { LimitsEditorData } from '#lib/features/limits/limits-editor.server.ts';
	import LimitsEditor from '#lib/features/limits/limits-editor.svelte';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';
	import { FORM_DIALOG } from '#lib/features/tokens/dialog-frame.ts';
	import { can } from '#lib/permissions.ts';
	import { NEW_TEAM } from './new-team';

	export interface TeamChoice {
		id: string;
		name: string;
		/** the levels above a new project; null without `limits.write` on the team */
		parents: ParentLimits[] | null;
	}

	// Creates a project, or edits the name and description of the given one.
	let {
		project,
		teams = [],
		limitsData = null,
		teamId,
		onclose
	}: {
		project?: { id: string; name: string; description: string | null };
		/** those the user may add projects to */
		teams?: TeamChoice[];
		limitsData?: Promise<LimitsEditorData | null> | null;
		/** preselected team */
		teamId?: string | null;
		onclose: () => void;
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
	const editing = untrack(() => project);
	let name = $state(editing?.name ?? '');
	let description = $state(editing?.description ?? '');
	let team = $state(
		untrack(
			() => teams.find((t) => t.id === teamId)?.id ?? (teams.length === 1 ? teams[0]!.id : '')
		)
	);
	const mayCreateTeam = $derived(can(page.data.bindings ?? [], 'teams.write'));
	// The picker holds the id of a team, or the name of one that does not exist yet.
	const newTeam = $derived(team && !teams.some((t) => t.id === team) ? team : '');
	function chooseTeam(value: string) {
		team = value;
		form.set('teamId', undefined);
		form.set('newTeam', undefined);
	}
	let limits = $state('No limits of its own');
	let limitsOpen = $state(false);

	const editor = settled(() => limitsData);
	// Until a team is chosen the section shows what the organization sets, so that it
	// does not appear out of nowhere.
	const parents = $derived.by(() => {
		const chosen = teams.find((t) => t.id === team);
		return chosen ? chosen.parents : (teams.find((t) => t.parents)?.parents?.slice(0, 1) ?? null);
	});
	const limitError = $derived.by(() => {
		const hit = Object.entries(form.errors).find(([key, problem]) => problem && key in NO_LIMITS);
		return hit ? { field: hit[0], message: hit[1] } : null;
	});
	$effect(() => {
		if (limitError) limitsOpen = true;
	});

	const nameProblem = () => (name.trim() ? undefined : 'Enter a name');
	const validate = () => ({
		name: nameProblem(),
		teamId: !editing && !team ? 'Choose a team' : undefined
	});

	async function onSuccess(data: Record<string, unknown>) {
		if (editing) {
			await refreshAll();
			onclose();
			return;
		}
		const created = data.project as { id: string; name: string };
		const first = !page.data.showProjects;
		await goto(resolve('/app/projects/[id]', { id: created.id }), { refreshAll: true });
		if (first) toast(`${created.name} created. Tokens now show their project.`);
	}
</script>

<Dialog.Root open onOpenChange={(value) => !value && onclose()}>
	<Dialog.Content class={FORM_DIALOG}>
		<Dialog.Title class="pr-8 text-base leading-6 font-semibold">
			{editing ? `Edit ${editing.name}` : 'New project'}
		</Dialog.Title>
		<form
			method="post"
			action={editing ? '/app/projects?/update' : '/app/projects?/create'}
			class="grid min-w-0 gap-5"
			novalidate
			use:enhance={form.submit({ validate, onSuccess })}
		>
			{#if editing}<input type="hidden" name="id" value={editing.id} />{/if}
			<FormField label="Name" error={form.errors.name}>
				{#snippet children(control)}
					<Input
						{...control}
						name="name"
						bind:value={name}
						maxlength={100}
						autocomplete="off"
						data-1p-ignore
						onblur={() => name && form.set('name', nameProblem())}
						oninput={() => form.errors.name && form.set('name', nameProblem())}
					/>
				{/snippet}
			</FormField>
			{#if !editing}
				{#if page.data.showTeams}
					<FormField label="Team" error={form.errors.teamId ?? form.errors.newTeam}>
						{#snippet children(control)}
							<Combobox
								{...control}
								bind:value={() => team, chooseTeam}
								options={teams.map((t) => ({ value: t.id, label: t.name }))}
								placeholder="Choose a team"
								searchLabel={mayCreateTeam ? 'Find or create a team' : 'Find a team'}
								create={mayCreateTeam ? 'team' : undefined}
							/>
						{/snippet}
					</FormField>
					<input type="hidden" name="teamId" value={newTeam ? NEW_TEAM : team} />
					<input type="hidden" name="newTeam" value={newTeam} />
				{:else}
					<input type="hidden" name="teamId" value={team} />
				{/if}
			{/if}
			<FormField label="Description" optional error={form.errors.description}>
				{#snippet children(control)}
					<Textarea
						{...control}
						name="description"
						bind:value={description}
						maxlength={500}
						rows={2}
					/>
				{/snippet}
			</FormField>
			{#if !editing && parents && editor.current}
				<DisclosureSection title="Limits" summary={limits} bind:open={limitsOpen}>
					<LimitsEditor
						embedded
						level="project"
						limits={NO_LIMITS}
						{parents}
						connections={editor.current.connections}
						models={editor.current.models}
						aliases={editor.current.aliases}
						error={limitError}
						bind:summary={limits}
						onInvalid={() => (limitsOpen = true)}
					/>
				</DisclosureSection>
			{/if}
			<FormError message={form.message} />
			<div class="flex flex-wrap justify-end gap-2">
				<Button variant="outline" class="border-edge" onclick={onclose}>Cancel</Button>
				<SubmitButton pending={form.pending}>
					{editing ? 'Save project' : 'Create project'}
				</SubmitButton>
			</div>
		</form>
	</Dialog.Content>
</Dialog.Root>
