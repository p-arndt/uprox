<script lang="ts">
	import ConfirmDialog from '#lib/components/form/confirm-dialog.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { MemberBinding } from '#lib/server/members.ts';
	import { placeText } from './places';

	let {
		open = $bindable(false),
		member,
		binding,
		last,
		self,
		showTeams
	}: {
		open?: boolean;
		member: { name: string };
		binding: MemberBinding;
		/** no other role is left afterwards; false also when the reader cannot tell */
		last: boolean;
		self: boolean;
		showTeams: boolean;
	} = $props();

	const where = $derived(
		placeText(
			binding.scope,
			binding.scopeName,
			showTeams,
			binding.scope.type === 'organization' ? 'the' : 'bare'
		)
	);
	const description = $derived.by(() => {
		if (last) {
			return self
				? m.people_remove_keeps_account_self({ name: member.name })
				: m.people_remove_keeps_account({ name: member.name });
		}
		return self ? m.people_remove_other_roles_self() : m.people_remove_other_roles();
	});
</script>

<ConfirmDialog
	bind:open
	title={m.people_remove_role_title({ role: binding.roleName, where, name: member.name })}
	{description}
	actionLabel={m.people_remove_role_action()}
	action="/app/members?/removeBinding"
>
	{#snippet fields()}<input type="hidden" name="bindingId" value={binding.id} />{/snippet}
</ConfirmDialog>
