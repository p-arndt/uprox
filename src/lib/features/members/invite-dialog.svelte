<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { aroundSlot, SLOT } from '#lib/i18n.ts';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import CopyField from '#lib/components/data/copy-field.svelte';
	import EntityDialog from '#lib/components/form/entity-dialog.svelte';
	import FormError from '#lib/components/form/form-error.svelte';
	import FormField from '#lib/components/form/form-field.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { accountErrors } from '#lib/features/auth/account-form.ts';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';
	import type { RoleView } from '#lib/server/members.ts';
	import PlaceField from './place-field.svelte';
	import type { PlaceOption } from './places';
	import RolePicker from './role-picker.svelte';
	import { preferredRole, roleHint } from './role-choice';

	let {
		open,
		onClose,
		roles,
		places
	}: { open: boolean; onClose: () => void; roles: RoleView[]; places: PlaceOption[] } = $props();

	const submission = new FormState();
	let email = $state('');
	let chosenPlace = $state('');
	let chosenRole = $state('');
	let link = $state<{ url: string; email: string } | null>(null);

	const place = $derived(places.find((p) => p.value === chosenPlace) ?? places[0]);
	const offered = $derived(roles.filter((r) => place?.roles.includes(r.key)));
	const role = $derived(preferredRole(offered, chosenRole));
	const hint = $derived(place ? roleHint(role, place.type, page.data.showTeams) : null);
	const [introBefore, introAfter] = $derived(
		aroundSlot(m.people_invite_link_intro({ email: SLOT }))
	);

	function close() {
		onClose();
		email = chosenPlace = chosenRole = '';
		link = null;
		submission.reset();
	}

	const validate = () => ({ ...accountErrors({ email }) });

	async function sent(data: Record<string, unknown>) {
		await refreshAll();
		if (data.emailed) {
			toast(m.people_invite_sent({ email: email.trim() }));
			close();
		} else {
			link = { url: String(data.url), email: email.trim() };
		}
	}
</script>

<EntityDialog
	{open}
	onClose={close}
	title={link ? m.people_invitation_created() : m.people_invite_title()}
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
			action="/app/members?/invite"
			class="grid gap-5"
			novalidate
			oninput={submission.typed}
			use:enhance={submission.submit({ validate, onSuccess: sent })}
		>
			<FormField label={m.people_email_label()} error={submission.errors.email}>
				{#snippet children(control)}
					<Input
						{...control}
						name="email"
						type="email"
						autocomplete="off"
						bind:value={email}
						onblur={() => email && submission.set('email', accountErrors({ email }).email)}
					/>
				{/snippet}
			</FormField>
			<PlaceField
				bind:value={() => place?.value ?? '', (value) => (chosenPlace = value)}
				{places}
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
				<SubmitButton pending={submission.pending}>{m.people_send_invitation()}</SubmitButton>
			</div>
		</form>
	{/if}
</EntityDialog>
