<script lang="ts">
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { resolve } from '$app/paths';
	import ConfirmAction from '#lib/components/form/confirm-action.svelte';
	import FormError from '#lib/components/form/form-error.svelte';
	import DetailHeader from '#lib/components/layout/detail-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import { formatDateTime, formatUsd, relativeTime } from '#lib/format.ts';
	import { inlineLimitsFromRow } from '#lib/features/templates/inline-limits.ts';
	import { projectTypeLabel } from '../../projects/project-display';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Plus from '@lucide/svelte/icons/plus';
	import UsersRound from '@lucide/svelte/icons/users-round';
	import AddTeamMemberDialog from './add-team-member-dialog.svelte';
	import TeamLimitsForm from './team-limits-form.svelte';
	import TeamMembersTable from './team-members-table.svelte';
	import { budgetPercent, memberCountLabel } from '../team-display';

	let { data, form } = $props();
	let addOpen = $state(false);
	let renameOpen = $state(false);
	let renamePending = $state(false);

	// Actions that finish inside their own dialog or form toast on their own; only
	// the rename dialog and the delete confirmation need the page-level handling.
	$effect(() => {
		if (!form) return;
		if (form.success && form.action === 'rename') {
			renameOpen = false;
			toast.success('Team updated');
		} else if (form.message && form.action === 'delete') {
			toast.error(form.message);
		}
	});

	const renameError = $derived(form?.action === 'rename' ? form.message : null);
	const addError = $derived(form?.action === 'addMember' ? form.message : null);
	const limitsError = $derived(form?.action === 'updateLimits' ? form.message : null);

	const limitValues = $derived(inlineLimitsFromRow(data.team));
	const memberCount = $derived(data.members.length);
	const projectCount = $derived(data.projects.length);
	const usageLabel = $derived(data.budget?.window === 'monthly' ? '/ month' : '/ day');
</script>

<PageShell width="wide">
	<DetailHeader icon={UsersRound} eyebrow="Team" title={data.team.name}>
		{#snippet meta()}
			{#if data.team.department}{data.team.department} ·
			{/if}{memberCountLabel(memberCount)} · {projectCount}
			{projectCount === 1 ? 'project' : 'projects'} · created
			<time
				datetime={new Date(data.team.createdAt).toISOString()}
				title={formatDateTime(data.team.createdAt)}
			>
				{relativeTime(data.team.createdAt)}
			</time>
		{/snippet}
	</DetailHeader>

	<section class="space-y-3">
		<div class="flex flex-wrap items-end justify-between gap-3">
			<div class="space-y-1">
				<h2 class="text-sm font-medium">Members</h2>
				<p class="text-sm text-muted-foreground">
					{#if data.canManage}
						Team admins manage the team's members, projects and limits.
					{:else}
						The people in this team. Ask a team admin to change who is in it.
					{/if}
				</p>
			</div>
			{#if data.canManage}
				<Button size="sm" onclick={() => (addOpen = true)}
					><Plus class="size-4" /> Add member</Button
				>
			{/if}
		</div>
		<TeamMembersTable members={data.members} canManage={data.canManage} />
	</section>

	<section class="space-y-3">
		<div class="space-y-1">
			<h2 class="text-sm font-medium">Projects</h2>
			<p class="text-sm text-muted-foreground">
				Projects in this team. Move a project to another team from its edit form.
			</p>
		</div>
		{#if data.projects.length === 0}
			<div
				class="flex flex-col items-center gap-2 rounded-2xl border border-dashed py-8 text-center"
			>
				<p class="text-sm text-muted-foreground">No projects in this team yet.</p>
			</div>
		{:else}
			<div class="data-table">
				<Table.Root>
					<Table.Header>
						<Table.Row>
							<Table.Head>Name</Table.Head>
							<Table.Head>Type</Table.Head>
							<Table.Head data-numeric>Tokens</Table.Head>
							<Table.Head data-numeric>Spend this month</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each data.projects as p (p.id)}
							<Table.Row>
								<Table.Cell class="font-medium">
									<a href={resolve('/app/projects/[id]', { id: p.id })} class="hover:underline"
										>{p.name}</a
									>
								</Table.Cell>
								<Table.Cell>
									<Badge variant="secondary">{projectTypeLabel(p.type)}</Badge>
								</Table.Cell>
								<Table.Cell
									data-numeric
									class={p.activeTokenCount === 0 ? 'text-muted-foreground' : ''}
								>
									{p.activeTokenCount}
								</Table.Cell>
								<Table.Cell data-numeric class="text-muted-foreground">
									{formatUsd(p.spendUsd)}
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
		{/if}
	</section>

	<section class="space-y-5 tile p-5">
		<div class="flex flex-wrap items-start justify-between gap-3">
			<div class="space-y-1">
				<h2 class="text-sm font-medium">Limits & budget</h2>
				<p class="text-sm text-muted-foreground">
					One budget for everything the team spends. Its projects and tokens can narrow these
					limits, never widen them.
				</p>
			</div>
			{#if data.budget}
				{@const pct = budgetPercent(data.budget.spentUsd, data.budget.budgetUsd)}
				<div class="min-w-48 space-y-1.5 text-xs">
					<div class="flex items-baseline justify-between gap-2">
						<span class="text-muted-foreground">
							{formatUsd(data.budget.spentUsd)} of {formatUsd(data.budget.budgetUsd)}
							{usageLabel}
						</span>
						<span class="mono-data text-foreground">{pct}%</span>
					</div>
					<div class="h-[3px] overflow-hidden rounded-full bg-muted">
						<div
							class="h-full rounded-full {pct >= 100 ? 'bg-destructive' : 'bg-brand-strong'}"
							style="width: {pct}%"
						></div>
					</div>
				</div>
			{/if}
		</div>
		<TeamLimitsForm
			values={limitValues}
			membersCanCreateTokens={data.team.membersCanCreateTokens}
			membersCanManageProjects={data.team.membersCanManageProjects}
			providers={data.providers}
			templates={data.templates}
			modelSuggestions={data.modelSuggestions}
			inherited={data.inherited}
			canManage={data.canManage}
			message={limitsError}
		/>
	</section>

	{#if data.canManage}
		<section class="space-y-4 tile p-5">
			<div class="space-y-1">
				<h2 class="text-sm font-medium">Danger zone</h2>
				<p class="text-sm text-muted-foreground">Renaming is safe. Deleting cannot be undone.</p>
			</div>
			<div class="flex flex-wrap items-center gap-2">
				<Button variant="outline" onclick={() => (renameOpen = true)}>
					<Pencil class="size-4" /> Edit name and department
				</Button>
				{#if data.canDelete && projectCount === 0}
					<ConfirmAction
						action="?/delete"
						title={`Delete “${data.team.name}”?`}
						description="The team is removed. Its members lose access to it. This can't be undone."
						actionLabel="Delete team"
					>
						{#snippet trigger({ props })}
							<Button
								{...props}
								variant="outline"
								class="text-muted-foreground hover:text-destructive"
							>
								Delete team
							</Button>
						{/snippet}
					</ConfirmAction>
				{:else if data.canDelete}
					<p class="text-sm text-muted-foreground">
						Move or delete its {projectCount}
						{projectCount === 1 ? 'project' : 'projects'} before deleting the team.
					</p>
				{/if}
			</div>
		</section>
	{/if}
</PageShell>

{#if data.canManage}
	<AddTeamMemberDialog bind:open={addOpen} candidates={data.candidates} message={addError} />

	<Dialog.Root bind:open={renameOpen}>
		<Dialog.Content class="sm:max-w-md">
			<Dialog.Header>
				<Dialog.Title>Edit team</Dialog.Title>
				<Dialog.Description
					>The name shows up in lists, budgets and the project picker. The department groups teams
					in Costs.</Dialog.Description
				>
			</Dialog.Header>
			<form
				method="post"
				action="?/rename"
				class="space-y-4"
				use:enhance={() => {
					renamePending = true;
					return async ({ update }) => {
						renamePending = false;
						await update({ reset: false });
					};
				}}
			>
				<div class="space-y-2">
					<Label for="team-rename">Name</Label>
					<Input id="team-rename" name="name" value={data.team.name} required />
				</div>
				<div class="space-y-2">
					<Label for="team-department">Department</Label>
					{#if data.canSetDepartment}
						<Input
							id="team-department"
							name="department"
							value={data.team.department ?? ''}
							placeholder="None"
							list="team-departments"
							autocomplete="off"
						/>
						<datalist id="team-departments">
							{#each data.departments as d (d)}<option value={d}></option>{/each}
						</datalist>
						<p class="text-xs text-muted-foreground">Leave empty for none.</p>
					{:else}
						<p id="team-department" class="text-sm text-muted-foreground">
							{data.team.department ?? 'None'} · set by an Org admin
						</p>
					{/if}
				</div>
				<FormError message={renameError} />
				<Dialog.Footer>
					<Button type="submit" disabled={renamePending}>
						{#if renamePending}<Spinner />{/if}
						Save
					</Button>
				</Dialog.Footer>
			</form>
		</Dialog.Content>
	</Dialog.Root>
{/if}
