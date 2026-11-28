<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import FormError from '#lib/components/form/form-error.svelte';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import { formatUsd } from '#lib/format.ts';
	import Plus from '@lucide/svelte/icons/plus';
	import UsersRound from '@lucide/svelte/icons/users-round';
	import { budgetPercent, memberCountLabel, teamsSummary } from './team-display';

	let { data, form } = $props();
	let open = $state(false);
	let pending = $state(false);

	const memberTotal = $derived(data.teams.reduce((sum, t) => sum + t.memberCount, 0));
	const createError = $derived(form?.action === 'create' ? form.message : null);

	// The detail page redirects here after deleting a team, naming it once in the URL.
	onMount(() => {
		const deleted = page.url.searchParams.get('deleted');
		if (deleted === null) return;
		toast.success(`Team “${deleted}” deleted`);
		goto(resolve('app/teams'), { shallow: true, replace: true, state: page.state });
	});
</script>

<PageShell width="default">
	<PageHeader
		title="Teams"
		description="Groups of people and projects. Each team has its own admins, limits and budget."
	>
		{#snippet meta()}
			{teamsSummary(data.teams.length, memberTotal)}
		{/snippet}
		{#snippet action()}
			{#if data.canCreate}
				<Dialog.Root bind:open>
					<Dialog.Trigger>
						{#snippet child({ props })}
							<Button {...props}><Plus class="size-4" /> New team</Button>
						{/snippet}
					</Dialog.Trigger>
					<Dialog.Content class="sm:max-w-md">
						<Dialog.Header>
							<Dialog.Title>Create team</Dialog.Title>
							<Dialog.Description>
								A team starts empty. Add its members and projects on the next page.
							</Dialog.Description>
						</Dialog.Header>
						<form
							method="post"
							action="?/create"
							class="space-y-4"
							use:enhance={() => {
								pending = true;
								return async ({ update }) => {
									try {
										await update();
									} finally {
										pending = false;
									}
								};
							}}
						>
							<div class="space-y-2">
								<Label for="team-create-name">Name</Label>
								<Input id="team-create-name" name="name" placeholder="Platform" required />
							</div>
							<div class="space-y-2">
								<Label for="team-create-department"
									>Department <span class="text-muted-foreground">(optional)</span></Label
								>
								<Input
									id="team-create-department"
									name="department"
									placeholder="Engineering"
									list="team-departments"
									autocomplete="off"
								/>
								<datalist id="team-departments">
									{#each data.departments as d (d)}<option value={d}></option>{/each}
								</datalist>
								<p class="text-xs text-muted-foreground">
									Groups teams in Costs. It carries no rights or budget.
								</p>
							</div>
							<FormError message={createError} />
							<Dialog.Footer>
								<Button type="submit" disabled={pending}>
									{#if pending}<Spinner />{/if}
									Create team
								</Button>
							</Dialog.Footer>
						</form>
					</Dialog.Content>
				</Dialog.Root>
			{/if}
		{/snippet}
	</PageHeader>

	{#if data.teams.length === 0}
		<EmptyState
			icon={UsersRound}
			title={data.canCreate ? 'No teams yet' : 'You are not in a team yet'}
			description={data.canCreate
				? 'Create a team to group projects under shared limits and a budget.'
				: 'Ask an admin to add you to a team. Its projects and tokens will show up here.'}
		>
			{#if data.canCreate}
				<Button onclick={() => (open = true)}><Plus class="size-4" /> Add a team</Button>
			{/if}
		</EmptyState>
	{:else}
		<div class="data-table">
			<Table.Root>
				<Table.Header>
					<Table.Row>
						<Table.Head>Name</Table.Head>
						<Table.Head>Department</Table.Head>
						<Table.Head data-numeric>Members</Table.Head>
						<Table.Head data-numeric>Projects</Table.Head>
						<Table.Head data-numeric>Spend this month</Table.Head>
						<Table.Head>Budget</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each data.teams as t (t.id)}
						<Table.Row class="group relative">
							<Table.Cell>
								<!-- the link's ::after covers the whole row, so the row is clickable -->
								<a
									href={resolve('/app/teams/[id]', { id: t.id })}
									class="font-medium after:absolute after:inset-0 hover:underline"
								>
									{t.name}
								</a>
							</Table.Cell>
							<Table.Cell class="text-muted-foreground">{t.department ?? '—'}</Table.Cell>
							<Table.Cell data-numeric class="text-muted-foreground">
								{memberCountLabel(t.memberCount)}
							</Table.Cell>
							<Table.Cell data-numeric class="text-muted-foreground">{t.projectCount}</Table.Cell>
							<Table.Cell data-numeric class="text-muted-foreground">
								{formatUsd(t.spendUsd)}
							</Table.Cell>
							<Table.Cell>
								{#if t.budget}
									{@const pct = budgetPercent(t.budget.spentUsd, t.budget.budgetUsd)}
									<div class="min-w-36 space-y-1.5">
										<div class="flex items-baseline justify-between gap-2 text-xs">
											<span class="text-muted-foreground">
												{formatUsd(t.budget.spentUsd)} of {formatUsd(t.budget.budgetUsd)}
												{t.budgetWindow === 'monthly' ? '/ month' : '/ day'}
											</span>
											<span class="mono-data text-foreground">{pct}%</span>
										</div>
										<div class="h-[3px] overflow-hidden rounded-full bg-muted">
											<div
												class="h-full rounded-full {pct >= 100
													? 'bg-destructive'
													: 'bg-brand-strong'}"
												style="width: {pct}%"
											></div>
										</div>
									</div>
								{:else}
									<span class="text-xs text-muted-foreground">No budget</span>
								{/if}
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>
	{/if}
</PageShell>
