<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import FormError from '#lib/components/form/form-error.svelte';
	import FormField from '#lib/components/form/form-field.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { aroundSlot, SLOT } from '#lib/i18n.ts';
	import { m } from '#lib/paraglide/messages.js';
	import {
		actionProblem,
		focusFirstError,
		postAction
	} from '#lib/features/connections/post-action.ts';
	import { isServed, targetErrors, targetOptions, type TargetContext } from './alias-targets';
	import TargetList from './target-list.svelte';

	let {
		alias,
		context,
		known,
		onsaved,
		oncancel
	}: {
		/** null creates one */
		alias: { id: string; name: string; targets: string[] } | null;
		context: TargetContext;
		/** models to suggest while the gateway does not answer */
		known: readonly string[];
		onsaved: (name: string) => void;
		oncancel: () => void;
	} = $props();

	let form = $state<HTMLFormElement>();
	let name = $state(untrack(() => alias?.name ?? ''));
	let entries = $state(untrack(() => (alias?.targets ?? ['']).map((value, id) => ({ id, value }))));
	let submitted = $state(false);
	let pending = $state(false);
	let nameError = $state<string | null>(null);
	let formError = $state<string | null>(null);

	const [replaceBefore, replaceAfter] = $derived(aroundSlot(m.aliases_replaces({ link: SLOT })));
	const options = $derived(targetOptions(context, known));
	const problems = $derived(targetErrors(entries.map((e) => e.value)));
	// a duplicate shows at once, a missing choice only after an attempt to save
	const shown = $derived(
		problems.map((problem, i) => (submitted || entries[i]?.value.trim() ? problem : null))
	);
	const replaces = $derived(name.trim() !== '' && isServed(name.trim(), context) === true);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (pending) return;
		submitted = true;
		formError = null;
		nameError = name.trim() ? null : m.aliases_enter_name();
		if (nameError || problems.some(Boolean)) {
			await tick();
			return focusFirstError(form);
		}
		const data = new FormData();
		if (alias) data.set('id', alias.id);
		data.set('name', name);
		for (const entry of entries) data.append('targets', entry.value);
		pending = true;
		const result = await postAction(`${resolve('/app/models')}?/saveAlias`, data);
		pending = false;
		if (result.type === 'success') return onsaved(name.trim());
		const problem = actionProblem(result);
		if (problem.field === 'name') nameError = problem.message;
		else formError = problem.message;
		await tick();
		focusFirstError(form);
	}
</script>

<form bind:this={form} class="grid min-w-0 grid-cols-1 gap-5" novalidate onsubmit={submit}>
	<div class="grid gap-1.5">
		<FormField label={m.aliases_col_name()} error={nameError} hint={m.aliases_name_hint()}>
			{#snippet children(control)}
				<Input
					{...control}
					bind:value={name}
					autocomplete="off"
					spellcheck={false}
					class="font-mono"
					oninput={() => (nameError = null)}
				/>
			{/snippet}
		</FormField>
		{#if replaces}
			<p class="text-attention-ink">
				{replaceBefore}<span class="font-mono break-all">{name.trim()}</span>{replaceAfter}
			</p>
		{/if}
	</div>
	<TargetList bind:entries {options} {context} errors={shown} />
	<FormError message={formError} />
	<div class="flex flex-wrap justify-end gap-2">
		<Button variant="outline" onclick={oncancel}>{m.connections_cancel()}</Button>
		<SubmitButton {pending}>{alias ? m.aliases_save() : m.aliases_create()}</SubmitButton>
	</div>
</form>
