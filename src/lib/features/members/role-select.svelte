<script lang="ts">
	import { tick } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { enhance } from '$app/forms';
	import ConfirmDialog from '#lib/components/form/confirm-dialog.svelte';
	import SelectField from '#lib/components/form/select-field.svelte';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';
	import type { MemberBinding, RoleView } from '#lib/server/members.ts';
	import { gainedAbilityList } from './abilities';
	import { placeText, placeValue } from './places';

	// Changes a role as soon as another one is chosen, except where that hands over
	// the whole organization or may lock the reader out.
	let {
		member,
		binding,
		roles,
		self,
		showTeams
	}: {
		member: { userId: string; name: string };
		binding: MemberBinding;
		/** the roles the reader may hand out on this scope */
		roles: RoleView[];
		self: boolean;
		showTeams: boolean;
	} = $props();

	const submission = new FormState();
	let form = $state<HTMLFormElement>();
	let chosen = $state<RoleView | null>(null);
	let confirming = $state(false);

	const where = $derived(placeText(binding.scope, binding.scopeName, showTeams, 'bare'));
	const current = $derived(roles.find((r) => r.key === binding.roleKey) ?? null);
	const gained = $derived(
		chosen ? gainedAbilityList(chosen, current, binding.scope, showTeams) : []
	);
	const consequences = $derived.by(() => {
		if (gained.length) {
			const abilities = gained.map((a) => a.lower()).join(', ');
			return self
				? m.people_role_change_gained_self({ abilities })
				: m.people_role_change_gained({ abilities });
		}
		if (self) return m.people_role_change_self();
		return m.people_role_change_here({
			place: placeText(binding.scope, binding.scopeName, showTeams, 'the')
		});
	});

	async function choose(key: string) {
		const next = roles.find((r) => r.key === key);
		if (!next || key === binding.roleKey) return;
		chosen = next;
		const powerful = binding.scope.type === 'organization' && (key === 'owner' || key === 'admin');
		if (powerful || self) {
			confirming = true;
			return;
		}
		await tick();
		form?.requestSubmit();
	}
</script>

{#snippet change()}
	<input type="hidden" name="userId" value={member.userId} />
	<input type="hidden" name="scope" value={placeValue(binding.scope)} />
	<input type="hidden" name="role" value={chosen?.key ?? binding.roleKey} />
{/snippet}

<form
	method="post"
	action="/app/members?/setBinding"
	bind:this={form}
	use:enhance={submission.submit()}
	aria-busy={submission.pending}
>
	{@render change()}
	<SelectField
		aria-label={m.people_role_of_label({ name: member.name, where })}
		bind:value={() => (submission.pending && chosen ? chosen.key : binding.roleKey), choose}
		options={roles.map((r) => ({ value: r.key, label: r.name }))}
		class="w-36"
	/>
	{#if submission.message}<p role="alert" class="mt-1 text-alarm">{submission.message}</p>{/if}
</form>

{#if chosen}
	<ConfirmDialog
		bind:open={confirming}
		title={m.people_role_change_title({ name: member.name, role: chosen.name })}
		description={consequences}
		actionLabel={m.people_role_change_action({ role: chosen.name })}
		action="/app/members?/setBinding"
		danger={false}
	>
		{#snippet fields()}
			{@render change()}
		{/snippet}
	</ConfirmDialog>
{/if}
