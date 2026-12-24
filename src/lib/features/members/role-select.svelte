<script lang="ts">
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import ConfirmDialog from '#lib/components/form/confirm-dialog.svelte';
	import SelectField from '#lib/components/form/select-field.svelte';
	import { FormState } from '#lib/features/shell/form-state.svelte.ts';
	import type { MemberBinding, RoleView } from '#lib/server/members.ts';
	import { gainedAbilities } from './abilities';
	import { capitalize, placeName, placeValue } from './places';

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

	const where = $derived(placeName(binding.scope, binding.scopeName, showTeams));
	const current = $derived(roles.find((r) => r.key === binding.roleKey) ?? null);
	const gained = $derived(chosen ? gainedAbilities(chosen, current, binding.scope, showTeams) : []);
	const consequences = $derived(
		[
			gained.length ? `They can then also: ${gained.map((g) => g.toLowerCase()).join(', ')}.` : '',
			self ? 'You may lose access to this page.' : ''
		]
			.filter(Boolean)
			.join(' ') || `Their role on the ${where} changes at once.`
	);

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
		aria-label="Role of {member.name}, {where}"
		bind:value={() => (submission.pending && chosen ? chosen.key : binding.roleKey), choose}
		options={roles.map((r) => ({ value: r.key, label: r.name }))}
		class="w-36"
	/>
	{#if submission.message}<p role="alert" class="mt-1 text-alarm">{submission.message}</p>{/if}
</form>

{#if chosen}
	<ConfirmDialog
		bind:open={confirming}
		title="Make {member.name} {chosen.name}?"
		description={capitalize(consequences)}
		actionLabel="Make {chosen.name}"
		action="/app/members?/setBinding"
		danger={false}
	>
		{#snippet fields()}
			{@render change()}
		{/snippet}
	</ConfirmDialog>
{/if}
