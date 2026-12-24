<script lang="ts">
	import ConfirmDialog from '#lib/components/form/confirm-dialog.svelte';
	import type { MemberBinding } from '#lib/server/members.ts';
	import { placeName } from './places';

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

	const place = $derived(placeName(binding.scope, binding.scopeName, showTeams));
	const where = $derived(binding.scope.type === 'organization' ? `the ${place}` : place);
	const description = $derived(
		[
			last
				? `${member.name} keeps the account but can't see anything.`
				: 'Other roles stay as they are.',
			self ? 'You may lose access to this page.' : ''
		].join(' ')
	);
</script>

<ConfirmDialog
	bind:open
	title="Remove {binding.roleName} on {where} from {member.name}?"
	{description}
	actionLabel="Remove role"
	action="/app/members?/removeBinding"
>
	{#snippet fields()}<input type="hidden" name="bindingId" value={binding.id} />{/snippet}
</ConfirmDialog>
