<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import FormError from '#lib/components/form/form-error.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { ProviderInfo, TestOutcome } from './connections';
	import { focusFirstField } from './focus';
	import KeyFields from './key-fields.svelte';
	import { actionProblem, focusFirstError, postAction } from './post-action';
	import { testConnection } from './test-connection';

	let {
		id,
		provider,
		onreplaced,
		oncancel
	}: {
		/** of the connection */
		id: string;
		provider: ProviderInfo;
		/** the key is stored; the outcome is that of the test after it */
		onreplaced: (outcome: TestOutcome) => void;
		oncancel: () => void;
	} = $props();

	let form = $state<HTMLFormElement>();
	let phase = $state<'idle' | 'saving' | 'testing'>('idle');
	let errors = $state<Record<string, string>>({});
	let formError = $state<string | null>(null);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (phase !== 'idle' || !form) return;
		const data = new FormData(form);
		errors = {};
		formError = null;
		if (!provider.optionalAuth && !String(data.get('key') ?? '').trim()) {
			errors = { key: 'Enter the API key' };
			await tick();
			return focusFirstError(form);
		}
		phase = 'saving';
		const result = await postAction(`${resolve('/app/connections')}?/replaceKey`, data);
		if (result.type !== 'success') {
			phase = 'idle';
			const problem = actionProblem(result);
			if (problem.field) errors = { [problem.field]: problem.message };
			else formError = problem.message;
			await tick();
			return focusFirstError(form);
		}
		phase = 'testing';
		const outcome = await testConnection(id);
		phase = 'idle';
		onreplaced(outcome);
	}
</script>

<form
	bind:this={form}
	class="grid min-w-0 grid-cols-1 gap-5"
	novalidate
	onsubmit={submit}
	{@attach focusFirstField}
>
	<input type="hidden" name="id" value={id} />
	<KeyFields
		{provider}
		hint={provider.optionalAuth
			? 'The old password is overwritten. Leave both empty to use none.'
			: 'The old key is overwritten.'}
		error={errors.key}
		userError={errors.user}
	/>
	<FormError message={formError} />
	<div class="flex flex-wrap justify-end gap-2">
		<Button variant="outline" disabled={phase !== 'idle'} onclick={oncancel}>Cancel</Button>
		<Button type="submit" class="min-w-28" aria-disabled={phase !== 'idle'}>
			{phase === 'saving' ? 'Saving…' : phase === 'testing' ? 'Testing…' : 'Replace key'}
		</Button>
	</div>
	<p class="sr-only" role="status">
		{phase === 'saving' ? 'Saving' : phase === 'testing' ? 'Testing' : ''}
	</p>
</form>
