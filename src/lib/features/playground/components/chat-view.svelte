<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import type { PlaygroundModelOption } from '../types.ts';
	import type { Thread } from '../thread.svelte.ts';
	import Composer from './composer.svelte';
	import ModelSelect from './model-select.svelte';
	import ThreadLog from './thread-log.svelte';

	let {
		thread,
		models,
		model,
		system,
		draft = $bindable(''),
		onmodel
	}: {
		thread: Thread;
		models: PlaygroundModelOption[];
		model: string;
		system: string;
		draft: string;
		onmodel: (model: string) => void;
	} = $props();

	function send() {
		const prompt = draft.trim();
		if (!prompt || thread.busy) return;
		draft = '';
		void thread.send({ model, prompt, system });
	}
</script>

<section class="flex min-h-[420px] flex-col gap-5">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="w-72 max-w-full">
			<ModelSelect {models} value={model} label="Model" onchange={onmodel} />
		</div>
		{#if thread.messages.length > 0}
			<Button
				variant="ghost"
				size="sm"
				class="rounded-lg text-muted-foreground"
				disabled={thread.busy}
				onclick={() => thread.clear()}
			>
				<Trash2 class="size-3.5" />
				Clear chat
			</Button>
		{/if}
	</div>

	<div class="flex-1">
		{#if thread.messages.length === 0}
			<p class="max-w-md text-sm text-muted-foreground">
				Send a message to {model || 'a model'}. Each reply shows the tokens it used, what it cost,
				and how long it took.
			</p>
		{:else}
			<ThreadLog {thread} />
		{/if}
	</div>

	<Composer
		bind:value={draft}
		busy={thread.busy}
		disabled={!model}
		placeholder="Message {model || 'the model'}"
		sendLabel="Send"
		onsend={send}
		onstop={() => thread.stop()}
	/>
</section>
