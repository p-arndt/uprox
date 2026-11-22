<script lang="ts">
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.js';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import ChatView from '#lib/features/playground/components/chat-view.svelte';
	import CompareView from '#lib/features/playground/components/compare-view.svelte';
	import SystemPrompt from '#lib/features/playground/components/system-prompt.svelte';
	import { Race } from '#lib/features/playground/race.svelte.ts';
	import { Thread } from '#lib/features/playground/thread.svelte.ts';
	import FlaskConical from '@lucide/svelte/icons/flask-conical';

	let { data } = $props();

	// The threads and drafts live here rather than in the views, so switching
	// tabs (which unmounts a view) keeps the conversation and the draft.
	const chat = new Thread();
	const race = new Race(
		(() => {
			const first = data.models.find((m) => m.model === data.preselect) ?? data.models[0];
			const second = data.models.find((m) => m.model !== first?.model);
			return [first?.model, second?.model].filter((m): m is string => Boolean(m));
		})()
	);
	let chatDraft = $state('');
	let raceDraft = $state('');
	let system = $state('');
	let chatModel = $state<string | null>(null);

	const defaultChatModel = $derived(
		data.models.find((m) => m.model === data.preselect)?.model ?? data.models[0]?.model ?? ''
	);
	const selectedChatModel = $derived(chatModel ?? defaultChatModel);

	const tabs = [
		{ mode: 'chat', label: 'Chat' },
		{ mode: 'compare', label: 'Compare' }
	] as const;
</script>

<PageShell width="wide">
	<PageHeader
		title="Playground"
		description="Chat with a model through the gateway, as your sandbox. Every request is audited, costed and budgeted like any other."
	/>

	{#if data.sandboxDisabled}
		<EmptyState
			icon={FlaskConical}
			title="Sandboxes are turned off"
			description="The playground runs as your personal sandbox, and an Org admin has turned sandboxes off for this instance."
		/>
	{:else if data.models.length === 0}
		<EmptyState
			icon={FlaskConical}
			title="No model is ready to chat"
			description={data.isAdmin
				? 'Add a provider key. Each priced model whose provider has a key shows up here.'
				: 'Ask an admin to add a provider key. Models with a key show up here.'}
		>
			{#if data.isAdmin}
				<Button href={resolve('/app/providers')} class="rounded-lg">Add a provider key</Button>
			{/if}
		</EmptyState>
	{:else}
		<div class="flex flex-wrap items-center justify-between gap-3">
			<nav aria-label="Playground mode" class="inline-flex rounded-lg bg-muted p-0.5 text-sm">
				{#each tabs as tab (tab.mode)}
					<a
						href="?mode={tab.mode}"
						data-sveltekit-noscroll
						aria-current={data.mode === tab.mode ? 'page' : undefined}
						class="rounded-md px-3 py-1.5 transition-colors {data.mode === tab.mode
							? 'bg-card text-foreground shadow-sm'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						{tab.label}
					</a>
				{/each}
			</nav>
			<SystemPrompt bind:value={system} />
		</div>

		{#if data.mode === 'compare'}
			<CompareView {race} models={data.models} {system} bind:draft={raceDraft} />
		{:else}
			<ChatView
				thread={chat}
				models={data.models}
				model={selectedChatModel}
				{system}
				bind:draft={chatDraft}
				onmodel={(model) => (chatModel = model)}
			/>
		{/if}
	{/if}
</PageShell>
