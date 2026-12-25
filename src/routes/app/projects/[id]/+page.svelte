<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { m } from '#lib/paraglide/messages.js';
	import { aroundSlot, SLOT } from '#lib/i18n.ts';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ProjectMark from '#lib/components/brand/project-mark.svelte';
	import RelativeTime from '#lib/components/data/relative-time.svelte';
	import RowMenu from '#lib/components/data/row-menu.svelte';
	import ConfirmDialog from '#lib/components/form/confirm-dialog.svelte';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import Section from '#lib/components/layout/section.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import LimitsEditor from '#lib/features/limits/limits-editor.svelte';
	import LimitsInEffect from '#lib/features/limits/limits-in-effect.svelte';
	import AccessList from '#lib/features/members/access-list.svelte';
	import { setParams } from '#lib/features/shell/url-params.ts';
	import MoveProjectDialog from '#lib/features/projects/move-project-dialog.svelte';
	import ProjectDialog from '#lib/features/projects/project-dialog.svelte';
	import UsagePanel from '#lib/features/projects/usage-panel.svelte';
	import LinkTabs from '#lib/features/teams/link-tabs.svelte';
	import TokenCreateDialog from '#lib/features/tokens/token-create-dialog.svelte';
	import TokenTable from '#lib/features/tokens/token-table.svelte';
	import { can } from '#lib/permissions.ts';

	let { data } = $props();

	let task = $state<'edit' | 'move' | 'delete' | null>(null);
	const project = $derived(data.project);
	const scope = $derived({
		type: 'project' as const,
		projectId: project.id,
		teamId: project.teamId
	});
	const mayWrite = $derived(can(data.bindings, 'projects.write', scope));
	const mayCreate = $derived(data.projects.some((p) => p.id === project.id));
	const creating = $derived(mayCreate && page.url.searchParams.has('new'));
	const openForm = () => setParams({ new: '1' });
	const close = () => (task = null);

	const base = $derived(resolve('/app/projects/[id]', { id: project.id }));
	const LABELS = () => ({
		overview: m.nav_overview(),
		tokens: m.nav_tokens(),
		limits: m.projects_tab_limits(),
		access: m.projects_tab_access()
	});
	const createdParts = $derived(aroundSlot(m.projects_meta_created({ time: SLOT })));
	const tabs = $derived(
		data.tabs.map((tab) => ({
			label: LABELS()[tab],
			href: tab === 'overview' ? base : `${base}?tab=${tab}`,
			current: tab === data.tab
		}))
	);
	const menu = $derived(
		mayWrite
			? [
					{ label: m.projects_edit_menu(), onSelect: () => (task = 'edit') },
					...(data.showTeams && data.moveTargets.length
						? [{ label: m.projects_move_menu(), onSelect: () => (task = 'move') }]
						: []),
					...(data.showProjects
						? [
								{
									label: m.projects_delete_menu(),
									destructive: true,
									onSelect: () => (task = 'delete')
								}
							]
						: [])
				]
			: []
	);
	const revoked = $derived(m.projects_revoked_tokens({ count: project.activeTokens }));
</script>

<svelte:head><title>{m.projects_detail_title({ name: project.name })}</title></svelte:head>

<PageShell>
	<PageHeader
		title={project.name}
		description={project.description ?? undefined}
		back={{ href: resolve('/app/projects'), label: m.nav_projects() }}
	>
		{#snippet mark()}<ProjectMark name={project.name} class="size-9" />{/snippet}
		{#snippet meta()}
			{#if data.showTeams}
				<a
					href={resolve('/app/teams/[id]', { id: project.teamId })}
					class="text-foreground underline-offset-4 hover:underline"
				>
					{m.projects_team_link({ name: project.teamName })}
				</a>
			{/if}
			<span>{createdParts[0]}<RelativeTime value={project.createdAt} />{createdParts[1]}</span>
		{/snippet}
		{#snippet action()}
			{#if mayCreate}<Button onclick={openForm}>{m.nav_new_token()}</Button>{/if}
			<RowMenu name={project.name} actions={menu} />
		{/snippet}
	</PageHeader>

	<LinkTabs label={m.projects_pages_label()} {tabs} />

	{#if data.tokens}
		<TokenTable
			tokens={data.tokens}
			projects={data.projects}
			defaults={data.defaults}
			hideProject
			onnew={mayCreate ? openForm : undefined}
		/>
	{:else if data.limits}
		<!-- the line under the tabs already separates the first section -->
		<div class="grid gap-10 *:first:border-t-0 *:first:pt-0 max-md:[&_td]:w-auto!">
			<Section title={m.tokens_in_effect()} description={m.projects_in_effect_desc()}>
				<LimitsInEffect
					result={data.limits.effective}
					connections={data.limits.editor.connections}
					subject="project"
					{scope}
				/>
			</Section>
			<Section title={m.projects_limits_of_project()}>
				<LimitsEditor
					level="project"
					name={project.name}
					limits={data.limits.stored}
					parents={data.limits.parents}
					connections={data.limits.editor.connections}
					models={data.limits.editor.models}
					aliases={data.limits.editor.aliases}
					spent={data.limits.editor.spent}
					unpriced={data.limits.editor.unpriced}
					readonly={data.limits.readonly}
				/>
			</Section>
		</div>
	{:else if data.people}
		<AccessList
			{scope}
			members={data.people.members}
			invitations={data.people.invitations}
			roles={data.people.roles}
		/>
	{:else if data.overview}
		{#key project.id}<UsagePanel usage={data.overview} basePath={base} />{/key}
	{:else}
		<p class="text-muted-foreground">{m.projects_no_usage_access()}</p>
	{/if}
</PageShell>

{#if creating}
	<TokenCreateDialog
		open
		projects={data.projects}
		defaults={{ ...data.defaults, projectId: project.id }}
		onclose={() => setParams({ new: null })}
	/>
{/if}
{#if task === 'edit'}
	<ProjectDialog {project} onclose={close} />
{:else if task === 'move'}
	<MoveProjectDialog {project} teams={data.moveTargets} onclose={close} />
{/if}
<ConfirmDialog
	bind:open={() => task === 'delete', (open) => !open && close()}
	title={m.projects_delete_title({ name: project.name })}
	description={m.projects_delete_description({ revoked })}
	actionLabel={m.projects_delete_action()}
	action="/app/projects?/delete"
	confirmName={project.name}
	onDone={() => toast(m.projects_deleted_toast())}
>
	{#snippet fields()}<input type="hidden" name="id" value={project.id} />{/snippet}
</ConfirmDialog>
