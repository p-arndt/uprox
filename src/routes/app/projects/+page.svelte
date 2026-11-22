<script lang="ts">
	import { onMount } from 'svelte';
	import { refreshAll, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import { resolve } from '$app/paths';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import ProjectForm, { type ProjectFormValues } from './project-form.svelte';
	import ProjectRow from './project-row.svelte';
	import { emptyInlineLimits, inlineLimitsFromRow } from '#lib/features/templates/inline-limits.ts';
	import {
		actionError,
		projectsSummary,
		SUCCESS_MESSAGES,
		type ActionResult
	} from './project-display';
	import { can } from '#lib/permissions.ts';
	import Plus from '@lucide/svelte/icons/plus';
	import Boxes from '@lucide/svelte/icons/boxes';
	import PageShell from '#lib/components/layout/page-shell.svelte';

	let { data, form } = $props();
	let open = $state(false);
	let editing = $state<ProjectFormValues | null>(null);

	const canManage = $derived(can(data.actor, 'projects:manage'));
	// the caller's own sandbox is pinned first; Org admins also see everyone's, grouped below
	const teamProjects = $derived(data.projects.filter((p) => p.type !== 'sandbox'));
	const mySandbox = $derived(
		data.projects.find((p) => p.type === 'sandbox' && p.ownerUserId === data.actor.userId)
	);
	const otherSandboxes = $derived(
		data.projects.filter((p) => p.type === 'sandbox' && p.id !== mySandbox?.id)
	);
	const activeTokenTotal = $derived(data.projects.reduce((sum, s) => sum + s.activeTokenCount, 0));

	// The result whose dialog the user closed; keeps its error from reappearing on reopen.
	let dismissed = $state<ActionResult | null>(null);
	const createError = $derived(actionError(form, 'create', dismissed));
	const updateError = $derived(actionError(form, 'update', dismissed));

	const createValues: ProjectFormValues = {
		...emptyInlineLimits(),
		name: '',
		type: 'app',
		description: '',
		teamId: ''
	};

	// Close the active dialog and refresh once an action succeeds. Errors of
	// create/update render inside their dialog; delete has none left open.
	$effect(() => {
		if (!form) return;
		if (form.success) {
			open = false;
			editing = null;
			toast.success(SUCCESS_MESSAGES[form.action] ?? 'Done');
			refreshAll();
		} else if (form.message && form.action === 'delete') {
			toast.error(form.message);
		}
	});

	function closeDialogs() {
		dismissed = form ?? null;
	}

	// The detail page redirects here after deleting, naming the project once in the URL.
	onMount(() => {
		const deleted = page.url.searchParams.get('deleted');
		if (deleted === null) return;
		toast.success(`Project “${deleted}” deleted`);
		// the list reads no other query params, so the bare path is the clean URL
		goto(resolve('app/projects'), { shallow: true, replace: true, state: page.state });
	});

	type ProjectRow = (typeof data.projects)[number];
	function startEdit(s: ProjectRow) {
		editing = {
			id: s.id,
			name: s.name,
			type: s.type,
			description: s.description ?? '',
			teamId: s.teamId ?? '',
			...inlineLimitsFromRow(s)
		};
	}
</script>

<PageShell width="default">
	<PageHeader
		title="Projects"
		description="The apps, agents and workloads that call the gateway, each with its own tokens and shared limits."
	>
		{#snippet meta()}
			{projectsSummary(data.projects.length, activeTokenTotal)}
		{/snippet}
		{#snippet action()}
			{#if canManage}
				<Dialog.Root
					bind:open
					onOpenChange={(v) => {
						if (!v) closeDialogs();
					}}
				>
					<Dialog.Trigger>
						{#snippet child({ props })}
							<Button {...props}><Plus class="size-4" /> New project</Button>
						{/snippet}
					</Dialog.Trigger>
					<Dialog.Content class="max-h-[88vh] overflow-y-auto sm:max-w-lg">
						<Dialog.Header>
							<Dialog.Title>Create project</Dialog.Title>
							<Dialog.Description>
								Group tokens for one app or agent and give them shared limits and a budget.
							</Dialog.Description>
						</Dialog.Header>
						<ProjectForm
							defaults={data.defaults}
							modelSuggestions={data.modelSuggestions}
							action="?/create"
							submitLabel="Create project"
							idPrefix="svc-create"
							values={createValues}
							templates={data.templates}
							providers={data.providers}
							teams={data.teams}
							manageableTeamIds={data.manageableTeamIds}
							message={createError}
							resetOnSuccess
						/>
					</Dialog.Content>
				</Dialog.Root>
			{/if}
		{/snippet}
	</PageHeader>

	{#if data.projects.length === 0}
		<EmptyState
			icon={Boxes}
			title="No projects yet"
			description="Tokens you issue land in the Default project automatically. Create a project to group tokens by app or workload and give them shared limits."
		>
			<div class="flex flex-wrap items-center justify-center gap-2">
				{#if canManage}
					<Button onclick={() => (open = true)}><Plus class="size-4" /> New project</Button>
				{:else}
					<p class="text-sm text-muted-foreground">Ask an admin to create a project.</p>
				{/if}
				<Button variant="outline" href={resolve('app/tokens')}>Go to tokens</Button>
			</div>
		</EmptyState>
	{:else}
		<div class="data-table">
			<Table.Root>
				<Table.Header>
					<Table.Row>
						<Table.Head>Name</Table.Head>
						<Table.Head>Type</Table.Head>
						<Table.Head data-numeric>Tokens</Table.Head>
						<Table.Head data-numeric>Spend this month</Table.Head>
						<Table.Head>Created</Table.Head>
						<Table.Head class="w-12"><span class="sr-only">Actions</span></Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#if mySandbox}
						<ProjectRow
							project={mySandbox}
							spend={data.spend[mySandbox.id] ?? 0}
							{canManage}
							onEdit={startEdit}
						/>
					{/if}
					{#each teamProjects as s (s.id)}
						<ProjectRow project={s} spend={data.spend[s.id] ?? 0} {canManage} onEdit={startEdit} />
					{/each}
					{#if otherSandboxes.length > 0}
						<Table.Row class="bg-muted/40 hover:bg-muted/40">
							<Table.Cell colspan={6} class="py-2 text-xs font-medium">
								Sandboxes
								<span class="ml-1 text-muted-foreground tabular-nums"
									>· {otherSandboxes.length}</span
								>
							</Table.Cell>
						</Table.Row>
						{#each otherSandboxes as s (s.id)}
							<ProjectRow
								project={s}
								spend={data.spend[s.id] ?? 0}
								{canManage}
								onEdit={startEdit}
							/>
						{/each}
					{/if}
				</Table.Body>
			</Table.Root>
		</div>
	{/if}
</PageShell>

<Dialog.Root
	open={editing !== null}
	onOpenChange={(v) => {
		if (!v) {
			editing = null;
			closeDialogs();
		}
	}}
>
	<Dialog.Content class="max-h-[88vh] overflow-y-auto sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>Edit project</Dialog.Title>
			<Dialog.Description
				>Changes apply immediately to all tokens in this project.</Dialog.Description
			>
		</Dialog.Header>
		{#if editing}
			{#key editing.id}
				<ProjectForm
					defaults={data.defaults}
					modelSuggestions={data.modelSuggestions}
					action="?/update"
					submitLabel="Save changes"
					idPrefix="svc-edit"
					sandbox={editing.type === 'sandbox'}
					values={editing}
					templates={data.templates}
					providers={data.providers}
					teams={data.teams}
					manageableTeamIds={data.manageableTeamIds}
					message={updateError}
				/>
			{/key}
		{/if}
	</Dialog.Content>
</Dialog.Root>
