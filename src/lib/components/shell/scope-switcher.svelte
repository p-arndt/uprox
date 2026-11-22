<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import * as Command from '#lib/components/ui/command/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import {
		applyScopeParams,
		NO_SCOPE_SELECTION,
		type ScopeSelection
	} from '#lib/features/scope/scope.ts';
	import type {
		ResolvedScope,
		ScopeEnvironmentOption,
		ScopeOptions,
		ScopeProjectOption,
		ScopeTeamOption
	} from '#lib/server/scope.ts';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import X from '@lucide/svelte/icons/x';

	let { options, scope }: { options: ScopeOptions; scope: ResolvedScope } = $props();

	const team = $derived(options.teams.find((t) => t.id === scope.teamId) ?? null);
	const project = $derived(options.projects.find((p) => p.id === scope.projectId) ?? null);
	const environment = $derived(
		options.environments.find((e) => e.id === scope.environmentId) ?? null
	);
	// A single visible team makes the team part a repeat of the only choice there is.
	const showTeam = $derived(options.teams.length > 1);
	// The project picker follows the team: a team's projects, or all visible ones (sandbox included).
	const projectChoices = $derived(
		team ? options.projects.filter((p) => p.teamId === team.id) : options.projects
	);
	const anyScope = $derived(Boolean(scope.teamId || scope.projectId || scope.environmentId));

	let teamOpen = $state(false);
	let projectOpen = $state(false);
	let envOpen = $state(false);
	// Below md the team and environment pickers move into this sheet, so the top bar
	// keeps room for the breadcrumb and the project picker, which is the one most used.
	let sheetOpen = $state(false);
	const compactLabel = $derived(environment?.name ?? team?.name ?? 'All');

	/**
	 * Move to the same page with the new scope. Every scope key is written, empty
	 * for "All": an absent key would let the remembered cookie bring back the scope
	 * the user just cleared. The cursor belongs to the old scope, so it goes.
	 */
	function navigateTo(next: ScopeSelection) {
		const params = applyScopeParams(page.url.searchParams, next);
		params.delete('cursor');
		const search = params.toString();
		const href = search ? `${page.url.pathname}?${search}` : page.url.pathname;
		goto(href as ResolvedPathname);
	}

	function pickTeam(next: ScopeTeamOption | null) {
		teamOpen = false;
		// a project of another team no longer fits, so it goes, and its environment with it
		const fits = !project || !next || project.teamId === next.id;
		navigateTo({
			team: next?.slug ?? null,
			project: fits ? (project?.id ?? null) : null,
			env: fits ? (environment?.slug ?? null) : null
		});
	}

	function pickProject(next: ScopeProjectOption | null) {
		projectOpen = false;
		if (!next) {
			// "All projects" keeps the team and drops the environment, which needs a project
			navigateTo({ team: team?.slug ?? null, project: null, env: null });
			return;
		}
		// picking a project also selects its team; a sandbox has none
		const owner = next.teamId ? options.teams.find((t) => t.id === next.teamId) : undefined;
		navigateTo({ team: owner?.slug ?? null, project: next.id, env: null });
	}

	function pickEnv(next: ScopeEnvironmentOption | null) {
		envOpen = false;
		navigateTo({
			team: team?.slug ?? null,
			project: project?.id ?? null,
			env: next?.slug ?? null
		});
	}

	const triggerClass =
		'inline-flex h-8 max-w-[7.5rem] shrink-0 items-center gap-1 rounded-lg border bg-card px-2.5 text-[13px] text-foreground outline-none hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 sm:max-w-[11rem]';
	const desktopOnly = 'hidden md:inline-flex';
</script>

<div class="flex min-w-0 items-center gap-1" role="group" aria-label="Scope">
	{#if showTeam}
		<Popover.Root bind:open={teamOpen}>
			<Popover.Trigger class="{triggerClass} {desktopOnly}" aria-label="Team scope">
				<span class="truncate">{team?.name ?? 'All teams'}</span>
				<ChevronDown class="size-3.5 shrink-0 text-muted-foreground" />
			</Popover.Trigger>
			<Popover.Content class="w-56 p-0" align="start">
				<Command.Root>
					<Command.Input placeholder="Find a team…" />
					<Command.List>
						<Command.Empty>No teams found.</Command.Empty>
						<Command.Item value="All teams" onSelect={() => pickTeam(null)}>All teams</Command.Item>
						{#each options.teams as t (t.id)}
							<Command.Item value={t.name} onSelect={() => pickTeam(t)}>{t.name}</Command.Item>
						{/each}
					</Command.List>
				</Command.Root>
			</Popover.Content>
		</Popover.Root>
		<span class="hidden text-muted-foreground md:inline" aria-hidden="true">/</span>
	{/if}

	<Popover.Root bind:open={projectOpen}>
		<Popover.Trigger class={triggerClass} aria-label="Project scope">
			<span class="truncate"
				>{project ? (project.sandbox ? 'My sandbox' : project.name) : 'All projects'}</span
			>
			<ChevronDown class="size-3.5 shrink-0 text-muted-foreground" />
		</Popover.Trigger>
		<Popover.Content class="w-60 p-0" align="start">
			<Command.Root>
				<Command.Input placeholder="Find a project…" />
				<Command.List>
					<Command.Empty>No projects found.</Command.Empty>
					<Command.Item value="All projects" onSelect={() => pickProject(null)}
						>All projects</Command.Item
					>
					{#each projectChoices as p (p.id)}
						<Command.Item value={p.name} onSelect={() => pickProject(p)}>
							{p.sandbox ? 'My sandbox' : p.name}
						</Command.Item>
					{/each}
				</Command.List>
			</Command.Root>
		</Popover.Content>
	</Popover.Root>
	<span class="hidden text-muted-foreground md:inline" aria-hidden="true">/</span>

	<Popover.Root bind:open={envOpen}>
		<Popover.Trigger
			class="{triggerClass} {desktopOnly}"
			aria-label="Environment scope"
			disabled={!project}
		>
			<span class="truncate">{environment?.name ?? 'All envs'}</span>
			<ChevronDown class="size-3.5 shrink-0 text-muted-foreground" />
		</Popover.Trigger>
		<Popover.Content class="w-52 p-0" align="start">
			<Command.Root>
				<Command.Input placeholder="Find an environment…" />
				<Command.List>
					<Command.Empty>No environments found.</Command.Empty>
					<Command.Item value="All envs" onSelect={() => pickEnv(null)}>All envs</Command.Item>
					{#each options.environments as e (e.id)}
						<Command.Item value={e.name} onSelect={() => pickEnv(e)}>{e.name}</Command.Item>
					{/each}
				</Command.List>
			</Command.Root>
		</Popover.Content>
	</Popover.Root>

	{#if showTeam || project}
		<button
			type="button"
			class="inline-flex h-8 min-w-0 items-center gap-1 rounded-lg border bg-card px-2.5 text-[13px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden"
			aria-label="Team and environment scope"
			onclick={() => (sheetOpen = true)}
		>
			<span class="truncate">{compactLabel}</span>
			<ChevronDown class="size-3.5 shrink-0 text-muted-foreground" />
		</button>
	{/if}

	{#if anyScope}
		<button
			type="button"
			aria-label="Clear scope"
			title="Clear scope"
			onclick={() => navigateTo(NO_SCOPE_SELECTION)}
			class="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-foreground/[0.04] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
		>
			<X class="size-3.5" />
		</button>
	{/if}
</div>

<Sheet.Root bind:open={sheetOpen}>
	<Sheet.Content side="bottom" class="max-h-[80dvh] gap-0 overflow-y-auto rounded-t-[18px] p-0">
		<Sheet.Header class="px-5 pt-5 pb-3">
			<Sheet.Title class="font-display text-lg display-type">Scope</Sheet.Title>
			<Sheet.Description class="sr-only"
				>Narrow this page to a team or environment.</Sheet.Description
			>
		</Sheet.Header>
		<div class="flex flex-col gap-4 px-3 pb-6">
			{#if showTeam}
				<section class="space-y-1" aria-label="Team">
					<p class="px-2 text-xs text-muted-foreground">Team</p>
					<Button
						variant={team ? 'ghost' : 'secondary'}
						class="w-full justify-start rounded-lg"
						onclick={() => {
							sheetOpen = false;
							pickTeam(null);
						}}>All teams</Button
					>
					{#each options.teams as t (t.id)}
						<Button
							variant={team?.id === t.id ? 'secondary' : 'ghost'}
							class="w-full justify-start rounded-lg"
							onclick={() => {
								sheetOpen = false;
								pickTeam(t);
							}}>{t.name}</Button
						>
					{/each}
				</section>
			{/if}
			{#if project}
				<section class="space-y-1" aria-label="Environment">
					<p class="px-2 text-xs text-muted-foreground">Environment</p>
					<Button
						variant={environment ? 'ghost' : 'secondary'}
						class="w-full justify-start rounded-lg"
						onclick={() => {
							sheetOpen = false;
							pickEnv(null);
						}}>All envs</Button
					>
					{#each options.environments as e (e.id)}
						<Button
							variant={environment?.id === e.id ? 'secondary' : 'ghost'}
							class="w-full justify-start rounded-lg"
							onclick={() => {
								sheetOpen = false;
								pickEnv(e);
							}}>{e.name}</Button
						>
					{/each}
				</section>
			{/if}
		</div>
	</Sheet.Content>
</Sheet.Root>
