<script lang="ts">
	import RoleChip from './role-chip.svelte';

	// What each org role may do, next to the list that assigns them, so nobody has
	// to promote someone to find out. Team roles are set per team.
</script>

<section aria-label="Role permissions" class="tile px-4 py-3">
	<dl class="grid gap-4 text-xs sm:grid-cols-3">
		<div class="space-y-1.5">
			<dt><RoleChip role="owner" /></dt>
			<dd class="text-muted-foreground">
				Full access. Set up the instance; the role can't be changed or removed here.
			</dd>
		</div>
		<div class="space-y-1.5">
			<dt><RoleChip role="admin" /></dt>
			<dd class="text-muted-foreground">
				Full access across every team: providers, templates, projects, tokens, model prices,
				settings and members — including other admins.
			</dd>
		</div>
		<div class="space-y-1.5">
			<dt><RoleChip role="member" /></dt>
			<dd class="text-muted-foreground">
				Read-only, except in the teams where they are a team admin or hold a team permission. Team
				permissions are set per team.
			</dd>
		</div>
	</dl>
</section>
