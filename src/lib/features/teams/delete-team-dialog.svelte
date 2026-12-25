<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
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
		title={m.people_team_has_projects_title({ name: team.name })}
		description={m.people_team_move_projects({ count, name: team.name })}
	>
		<div class="flex flex-wrap justify-end gap-2">
			<Button variant="outline" class="border-edge" onclick={() => (open = false)}>
				{m.people_cancel()}
			</Button>
			<Button href={resolve('/app/teams/[id]', { id: team.id })} onclick={() => (open = false)}>
				{m.people_show_projects()}
			</Button>
		</div>
	</EntityDialog>
{:else}
	<ConfirmDialog
		bind:open
		title={m.people_delete_team_title({ name: team.name })}
		description={remaining
			? m.people_delete_team_description_last({ remaining })
			: m.people_delete_team_description()}
		actionLabel={m.people_delete_team_action()}
		action="?/delete"
	/>
{/if}
