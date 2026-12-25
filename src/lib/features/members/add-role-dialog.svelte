<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import EntityDialog from '#lib/components/form/entity-dialog.svelte';
	import FormError from '#lib/components/form/form-error.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';
	import type { MemberView, RoleView } from '#lib/server/members.ts';
	import PlaceField from './place-field.svelte';
	import { placeValue, type PlaceOption } from './places';
	import { preferredRole, roleHint } from './role-choice';
	import RolePicker from './role-picker.svelte';

	let {
		open,
		onClose,
		member,
		roles,
		places
	}: {
		open: boolean;
		onClose: () => void;
		member: MemberView;
		roles: RoleView[];
		places: PlaceOption[];
	} = $props();

	const submission = new FormState();
	let chosenPlace = $state('');
	let chosenRole = $state('');

	const heldAt = (value: string) => member.bindings.find((b) => placeValue(b.scope) === value);
	// A place without a role yet is the likelier target.
	const place = $derived(
		places.find((p) => p.value === chosenPlace) ?? places.find((p) => !heldAt(p.value)) ?? places[0]
	);
	const offered = $derived(roles.filter((r) => place?.roles.includes(r.key)));
	const role = $derived(preferredRole(offered, chosenRole));
	const hint = $derived(place ? roleHint(role, place.type, page.data.showTeams) : null);
	const replaced = $derived(place ? heldAt(place.value) : undefined);

	function close() {
		onClose();
		chosenPlace = chosenRole = '';
		submission.reset();
	}

	async function added() {
		await refreshAll();
		close();
	}
</script>

<EntityDialog {open} onClose={close} title={m.people_add_role_title({ name: member.name })}>
	<form
		method="post"
		action="/app/members?/setBinding"
		class="grid gap-5"
		use:enhance={submission.submit({ onSuccess: added })}
	>
		<input type="hidden" name="userId" value={member.userId} />
		<PlaceField
			bind:value={() => place?.value ?? '', (value) => (chosenPlace = value)}
			{places}
			hint={replaced ? m.people_replaces_role({ role: replaced.roleName }) : undefined}
			error={submission.errors.scope}
		/>
		<div>
			<RolePicker
				bind:value={() => role, (value) => (chosenRole = value)}
				roles={offered}
				error={submission.errors.role}
			/>
			{#if hint}
				<p role="status" class="mt-2 text-muted-foreground">{hint}</p>
			{/if}
		</div>
		<FormError message={submission.message} />
		<div class="flex flex-wrap justify-end gap-2">
			<Button variant="outline" onclick={close}>{m.people_cancel()}</Button>
			<SubmitButton pending={submission.pending}>{m.people_add_role()}</SubmitButton>
		</div>
	</form>
</EntityDialog>
