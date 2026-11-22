<script lang="ts">
	import { goto, refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { toast } from 'svelte-sonner';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import { tokenStatus, type RevealedSecret } from '#lib/features/tokens/tokens.ts';
	import { can } from '#lib/permissions.ts';
	import type { PageData } from './$types';
	import type { ActionResult } from '../project-display';
	import { SUCCESS_MESSAGES } from '../project-display';
	import { HUB_TABS, HUB_TAB_LABELS, hubHref, type HubTab } from './hub.ts';
	import { limitsMatrix } from './limits-chain.ts';
	import HubHeader from './hub-header.svelte';
	import OverviewTab from './overview-tab.svelte';
	import TokensTab from './tokens-tab.svelte';
	import LimitsTab from './limits-tab.svelte';
	import ConnectTab from './connect-tab.svelte';
	import SettingsTab from './settings-tab.svelte';
	import EditProjectDialog from './edit-project-dialog.svelte';
	import EnvironmentLimitsDialog from './environment-limits-dialog.svelte';

	/** every action result this page receives: the hub's own, plus the token rows' */
	type HubResult = ActionResult & {
		name?: string;
		revealed?: Omit<RevealedSecret, 'recopyable'>;
	};

	let { data, form }: { data: PageData; form: HubResult | null | undefined } = $props();

	const SUCCESS: Record<string, string> = {
		...SUCCESS_MESSAGES,
		updateProject: 'Project updated',
		setLogBodies: 'Request body setting saved'
	};

	const base = $derived(resolve('/app/projects/[id]', { id: data.project.id }));
	const selected = $derived(
		data.environments.find((e) => e.id === data.selectedEnvironmentId) ?? data.environments[0]
	);
	const canManage = $derived(can(data.actor, 'projects:manage'));
	const canIssue = $derived(can(data.actor, 'tokens:manage'));

	const matrix = $derived(
		selected
			? limitsMatrix({
					defaults: data.defaults,
					project: data.project,
					team: data.team,
					environment: selected,
					providerLabels: data.providerLabels
				})
			: null
	);
	const envBudgetUsd = $derived(matrix?.config.environmentBudget?.monthly.value ?? 0);
	const projectBudgetUsd = $derived(matrix?.config.projectBudget.monthly.value ?? 0);
	const projectSpendUsd = $derived(data.environments.reduce((sum, e) => sum + e.monthSpendUsd, 0));
	const envTokens = $derived(data.tokens.filter((t) => t.environmentId === selected?.id));
	const activeTokens = $derived(
		data.tokens.filter((t) => tokenStatus(t).label === 'active').length
	);
	const environmentOptions = $derived(
		data.environments.map((e) => ({ ...e, projectId: data.project.id }))
	);

	let editOpen = $state(false);
	let limitsTarget = $state<PageData['environments'][number] | null>(null);

	// Project and environment results. Token results are handled by the Tokens tab.
	$effect(() => {
		const result = form;
		if (!result) return;
		if (result.success) {
			if (result.action === 'updateProject') editOpen = false;
			if (result.action === 'updateEnvironment') limitsTarget = null;
			const message = result.action ? SUCCESS[result.action] : undefined;
			if (message) toast.success(message);
			if (result.action?.endsWith('Environment')) refreshAll();
		} else if (result.message && result.action === 'deleteProject') {
			toast.error(result.message);
		}
	});

	function selectTab(value: string) {
		if (!selected) return;
		void goto(hubHref(base, value as HubTab, selected.slug), { reset: false });
	}
</script>

{#if selected && matrix}
	<PageShell width="wide">
		<HubHeader
			project={data.project}
			team={data.team}
			environments={data.environments}
			{selected}
			tab={data.tab}
			{base}
			{canManage}
			onEdit={() => (editOpen = true)}
		/>

		<Tabs.Root value={data.tab} onValueChange={selectTab} class="mt-6 min-w-0">
			<Tabs.List class="w-full max-w-full justify-start overflow-x-auto">
				{#each HUB_TABS as tab (tab)}
					<Tabs.Trigger value={tab} class="flex-none">{HUB_TAB_LABELS[tab]}</Tabs.Trigger>
				{/each}
			</Tabs.List>

			<Tabs.Content value="overview" class="mt-6">
				{#if data.overview}
					<OverviewTab
						overview={data.overview}
						{base}
						projectId={data.project.id}
						envName={selected.name}
						envSlug={selected.slug}
						{envBudgetUsd}
						{projectBudgetUsd}
						envSpendUsd={selected.monthSpendUsd}
						{projectSpendUsd}
						tokens={envTokens}
						threshold={data.budgetThreshold}
					/>
				{/if}
			</Tabs.Content>

			<Tabs.Content value="tokens" class="mt-6">
				<TokensTab
					tokens={envTokens}
					envName={selected.name}
					projectId={data.project.id}
					project={data.project}
					environments={environmentOptions}
					templates={data.templates}
					providers={data.providers}
					defaults={data.defaults}
					modelSuggestions={data.modelSuggestions}
					sandboxDays={data.sandboxDays}
					{canManage}
					{canIssue}
					requestDaily={data.requestDaily}
					{form}
				/>
			</Tabs.Content>

			<Tabs.Content value="limits" class="mt-6">
				<LimitsTab
					{matrix}
					{canManage}
					onEditProject={() => (editOpen = true)}
					onEditEnvironment={() => (limitsTarget = selected)}
				/>
			</Tabs.Content>

			<Tabs.Content value="connect" class="mt-6">
				<ConnectTab tokens={envTokens} envName={selected.name} envSlug={selected.slug} {base} />
			</Tabs.Content>

			<Tabs.Content value="settings" class="mt-6">
				<SettingsTab
					project={data.project}
					teamName={data.team?.name ?? null}
					environments={data.environments}
					{activeTokens}
					{canManage}
					templates={data.templates}
					providers={data.providers}
					providerSecrets={data.providerSecrets}
					defaults={data.defaults}
					modelSuggestions={data.modelSuggestions}
					{form}
					onEditProject={() => (editOpen = true)}
				/>
			</Tabs.Content>
		</Tabs.Root>
	</PageShell>
{/if}

{#if canManage}
	<EditProjectDialog
		bind:open={editOpen}
		project={data.project}
		options={{
			defaults: data.defaults,
			modelSuggestions: data.modelSuggestions,
			templates: data.templates,
			providers: data.providers,
			teams: data.teams,
			manageableTeamIds: data.manageableTeamIds
		}}
		{form}
	/>

	<EnvironmentLimitsDialog
		bind:target={limitsTarget}
		project={data.project}
		templates={data.templates}
		providers={data.providers}
		secretOptions={data.providerSecrets}
		defaults={data.defaults}
		modelSuggestions={data.modelSuggestions}
		{form}
	/>
{/if}
