<script lang="ts">
	import { resolve } from '$app/paths';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import DetailHeader from '#lib/components/layout/detail-header.svelte';
	import Boxes from '@lucide/svelte/icons/boxes';
	import Pencil from '@lucide/svelte/icons/pencil';
	import { projectTypeLabel } from '../project-display';
	import { hubHref, type HubTab } from './hub.ts';

	type Env = { id: string; name: string; slug: string; isDefault: boolean };

	let {
		project,
		team,
		environments,
		selected,
		tab,
		base,
		canManage,
		onEdit
	}: {
		project: { name: string; type: string; description: string | null };
		team: { id: string; name: string } | null;
		environments: Env[];
		selected: Pick<Env, 'id'>;
		tab: HubTab;
		base: string;
		canManage: boolean;
		onEdit: () => void;
	} = $props();

	const isSandbox = $derived(project.type === 'sandbox');
</script>

<DetailHeader icon={Boxes} eyebrow="Project" title={project.name}>
	{#snippet badges()}
		{#if isSandbox}
			<Badge variant="outline">Sandbox</Badge>
		{:else if team}
			<a
				href={resolve('/app/teams/[id]', { id: team.id })}
				class="text-sm text-muted-foreground underline-offset-4 hover:underline">{team.name}</a
			>
		{/if}
		<Badge variant="secondary">{projectTypeLabel(project.type)}</Badge>
	{/snippet}
	{#snippet lede()}
		{#if project.description}
			<p class="text-sm text-muted-foreground">{project.description}</p>
		{/if}
	{/snippet}
	{#snippet action()}
		{#if canManage}
			<Button variant="outline" onclick={onEdit}><Pencil class="size-4" /> Edit</Button>
		{/if}
	{/snippet}
	{#snippet extra()}
		<nav
			aria-label="Environment"
			class="mt-3 flex max-w-full flex-wrap gap-1 rounded-xl bg-muted p-1"
		>
			{#each environments as env (env.id)}
				{@const current = env.id === selected.id}
				<a
					href={hubHref(base, tab, env.slug)}
					aria-current={current ? 'page' : undefined}
					data-sveltekit-noscroll
					class="inline-flex h-8 items-center gap-2 rounded-lg px-3 text-sm transition-colors {current
						? 'bg-card font-semibold text-foreground shadow-sm'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					{env.name}
					{#if env.slug !== env.name.toLowerCase()}<span
							class="mono-data text-xs text-muted-foreground">{env.slug}</span
						>{/if}
				</a>
			{/each}
		</nav>
	{/snippet}
</DetailHeader>
