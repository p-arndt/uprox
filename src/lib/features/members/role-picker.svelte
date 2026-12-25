<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import type { RoleView } from '#lib/server/members.ts';

	let {
		value = $bindable(''),
		roles,
		error
	}: { value?: string; roles: RoleView[]; error?: string } = $props();

	const id = $props.id();
</script>

<div>
	<p id="{id}-label" class="mb-1 leading-5 font-medium">{m.people_role_label()}</p>
	<RadioGroup.Root
		name="role"
		bind:value
		aria-labelledby="{id}-label"
		aria-describedby={error ? `${id}-error` : undefined}
		class="gap-0"
	>
		{#each roles as role (role.key)}
			<label
				for="{id}-{role.key}"
				class="flex min-h-9 items-start gap-2.5 py-2 pointer-coarse:min-h-11"
			>
				<RadioGroup.Item value={role.key} id="{id}-{role.key}" class="mt-0.5" />
				<span class="min-w-0">
					<span class="font-medium">{role.name}</span>
					{#if role.description}
						<span class="block text-muted-foreground">{role.description}</span>
					{/if}
				</span>
			</label>
		{/each}
	</RadioGroup.Root>
	{#if error}<p id="{id}-error" class="text-alarm">{error}</p>{/if}
</div>
