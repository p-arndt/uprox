<script lang="ts">
	import { resolve } from '$app/paths';
	import ConfirmDialog from '#lib/components/form/confirm-dialog.svelte';
	import EntityDialog from '#lib/components/form/entity-dialog.svelte';
	import { Button } from '#lib/components/ui/button/index.js';

	let {
		open = $bindable(),
		team,
		remaining
	}: {
		open: boolean;
		team: { id: string; name: string; projectCount: number };
		/** the one team left afterwards; null when several stay */
		remaining: string | null;
	} = $props();

	const count = $derived(team.projectCount);
</script>

{#if count > 0}
	<EntityDialog
		{open}
		onClose={() => (open = false)}
		title="{team.name} still has projects"
		description="Move or delete the {count} {count === 1
			? 'project'
			: 'projects'} of {team.name} first."
	>
		<div class="flex flex-wrap justify-end gap-2">
			<Button variant="outline" class="border-edge" onclick={() => (open = false)}>Cancel</Button>
			<Button href={resolve('/app/teams/[id]', { id: team.id })} onclick={() => (open = false)}>
				Show projects
			</Button>
		</div>
	</EntityDialog>
{:else}
	<ConfirmDialog
		bind:open
		title="Delete {team.name}?"
		description="People lose the roles they hold on this team.{remaining
			? ` Only ${remaining} remains, so teams disappear from the console.`
			: ''}"
		actionLabel="Delete team"
		action="?/delete"
	/>
{/if}
