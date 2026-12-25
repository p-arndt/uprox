<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { aroundSlot, SLOT } from '#lib/i18n.ts';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import CopyField from '#lib/components/data/copy-field.svelte';
	import Combobox from '#lib/components/form/combobox.svelte';
	import EntityDialog from '#lib/components/form/entity-dialog.svelte';
	import FormError from '#lib/components/form/form-error.svelte';
	import FormField from '#lib/components/form/form-field.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { accountErrors } from '#lib/features/auth/account-form.ts';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';
	import type { Scope } from '#lib/permissions.ts';
	import type { MemberView, RoleView } from '#lib/server/members.ts';
	import { placeValue } from './places';
	import { preferredRole, roleHint } from './role-choice';
	import RolePicker from './role-picker.svelte';

	// Gives an existing member a role on this scope, or invites an address to it.
	let {
		open,
		onClose,
		scope,
		people,
		roles
	}: {
		open: boolean;
		onClose: () => void;
		scope: Scope;
		people: MemberView[];
		roles: RoleView[];
	} = $props();

	const submission = new FormState();
	let person = $state('');
	let chosenRole = $state('');
	let link = $state<{ url: string; email: string } | null>(null);

	// Someone may type the address of a person who is on the list.
	const member = $derived(
		people.find((m) => m.userId === person || m.email.toLowerCase() === person.toLowerCase())
	);
	const role = $derived(preferredRole(roles, chosenRole));
	const [introBefore, introAfter] = $derived(
		aroundSlot(m.people_invite_link_intro({ email: SLOT }))
	);
	const hint = $derived(roleHint(role, scope.type, page.data.showTeams));

	function close() {
		onClose();
		person = chosenRole = '';
		link = null;
		submission.reset();
	}

	function validate(): Record<string, string | undefined> {
		if (member) return {};
		if (!person) return { email: m.people_person_required() };
		return { ...accountErrors({ email: person }) };
	}

	async function done(data: Record<string, unknown>) {
		await refreshAll();
		if (member || !('emailed' in data)) return close();
		if (data.emailed) {
			toast(m.people_invite_sent({ email: person }));
			close();
		} else {
			link = { url: String(data.url), email: person };
		}
	}
</script>

<EntityDialog
	{open}
	onClose={close}
	title={link ? m.people_invitation_created() : m.people_add_person()}
>
	{#if link}
		<p>
			{introBefore}<span class="break-all">{link.email}</span>{introAfter}
		</p>
		<CopyField label={m.people_invitation_link_label()} value={link.url} />
		<div class="flex justify-end"><Button onclick={close}>{m.people_done()}</Button></div>
	{:else}
		<form
			method="post"
			action="/app/members?/{member ? 'setBinding' : 'invite'}"
			class="grid gap-5"
			novalidate
			use:enhance={submission.submit({ validate, onSuccess: done })}
		>
			<input type="hidden" name="scope" value={placeValue(scope)} />
			{#if member}
				<input type="hidden" name="userId" value={member.userId} />
			{:else}
				<input type="hidden" name="email" value={person} />
			{/if}
			<FormField
				label={m.people_person_label()}
				hint={person && !member ? m.people_person_hint_new() : m.people_person_hint()}
				error={submission.errors.email ?? submission.errors.userId}
			>
				{#snippet children(control)}
					<Combobox
						{...control}
						bind:value={person}
						options={people.map((m) => ({ value: m.userId, label: `${m.name} (${m.email})` }))}
						placeholder={m.people_person_placeholder()}
						searchLabel={m.people_person_placeholder()}
						allowCustom
					/>
				{/snippet}
			</FormField>
			<div>
				<RolePicker
					bind:value={() => role, (value) => (chosenRole = value)}
					{roles}
					error={submission.errors.role}
				/>
				{#if hint}
					<p role="status" class="mt-2 text-muted-foreground">{hint}</p>
				{/if}
			</div>
			<FormError message={submission.message} />
			<div class="flex flex-wrap justify-end gap-2">
				<Button variant="outline" onclick={close}>{m.people_cancel()}</Button>
				<SubmitButton pending={submission.pending}>
					{person && !member ? m.people_send_invitation() : m.people_add_person()}
				</SubmitButton>
			</div>
		</form>
	{/if}
</EntityDialog>
