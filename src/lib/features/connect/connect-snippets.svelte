<script lang="ts">
	import { SLOT } from '#lib/i18n.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { onMount, untrack } from 'svelte';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import CodeBlock from '#lib/components/data/code-block.svelte';
	import Combobox from '#lib/components/form/combobox.svelte';
	import FormField from '#lib/components/form/form-field.svelte';
	import Notice from '#lib/components/layout/notice.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import { can } from '#lib/permissions.ts';
	import { isClaudeModel, type AliasOption } from './models';
	import { language } from './remembered-language.svelte';
	import { CLAUDE_CODE, claudeCode, FORMATS, snippets, type ApiFormat } from './snippets';

	let {
		baseUrl,
		models,
		aliases,
		token,
		defaultModel = null,
		hasConnection = true
	}: {
		/** the gateway's address without /v1 */
		baseUrl: string;
		/** none: the model name is typed */
		models: string[];
		aliases: AliasOption[];
		/** left out where the secret is not known; the code then names a placeholder */
		token?: string;
		defaultModel?: string | null;
		hasConnection?: boolean;
	} = $props();

	const [keepBefore = '', keepMiddle = '', keepAfter = ''] = m
		.connect_keep_setting({ env: SLOT, file: SLOT })
		.split(SLOT);

	let format = $state<ApiFormat>('responses');
	let model = $state(untrack(() => defaultModel ?? aliases[0]?.name ?? models[0] ?? ''));
	// Claude Code has good defaults of its own, so a model there is a deliberate choice.
	let claudeCodeModel = $state('');

	onMount(() => language.restore());

	const slot = $derived(format === 'messages' ? 'messages' : 'general');
	const isClaudeCode = $derived(format === 'messages' && language.messages === CLAUDE_CODE);
	const samples = $derived([
		...(format === 'messages' ? [claudeCode({ baseUrl, token, model: claudeCodeModel })] : []),
		...snippets(format, { baseUrl, token, model })
	]);
	const canConnect = $derived(can(page.data.bindings ?? [], 'connections.write'));

	const choices = $derived.by(() => {
		const names = new Set(aliases.map((a) => a.name));
		const listed = [
			...aliases.map((a) => ({ value: a.name, label: m.connect_alias_option({ name: a.name }) })),
			...models.filter((m) => !names.has(m)).map((m) => ({ value: m, label: m }))
		];
		const missing = model && !listed.some((o) => o.value === model);
		return missing ? [{ value: model, label: model }, ...listed] : listed;
	});
</script>

{#snippet modelField(
	label: string,
	placeholder: string,
	get: () => string,
	set: (value: string) => void
)}
	<FormField {label} class="max-w-sm">
		{#snippet children(control)}
			{#if models.length === 0}
				<Input
					{...control}
					bind:value={get, set}
					{placeholder}
					autocomplete="off"
					autocapitalize="off"
					spellcheck={false}
					class="font-mono"
				/>
			{:else}
				<Combobox
					{...control}
					bind:value={get, set}
					options={choices}
					{placeholder}
					searchLabel={m.connect_search_models()}
					allowCustom
					mono
				/>
			{/if}
		{/snippet}
	</FormField>
{/snippet}

<div class="grid min-w-0 gap-4">
	{#if !hasConnection}
		<Notice tone="attention" title={m.connect_no_provider()}>
			{#snippet action()}
				{#if canConnect}
					<Button
						variant="outline"
						size="sm"
						class="border-edge"
						href={`${resolve('/app/connections')}?new=1`}
					>
						{m.nav_connect_provider()}
					</Button>
				{/if}
			{/snippet}
		</Notice>
	{/if}

	<Tabs.Root bind:value={() => format, (value) => (format = value as ApiFormat)} class="gap-3">
		<Tabs.List class="h-auto! rounded-lg max-sm:w-full" aria-label={m.connect_format_label()}>
			{#each FORMATS as f (f.id)}
				<Tabs.Trigger
					value={f.id}
					class="h-7 rounded-md pointer-coarse:h-9 dark:data-active:bg-foreground/15"
				>
					{f.label}
				</Tabs.Trigger>
			{/each}
		</Tabs.List>
		{#each FORMATS as f (f.id)}
			<Tabs.Content value={f.id} class="grid min-w-0 gap-4">
				<p class="text-muted-foreground">{f.description()}</p>
				{#if isClaudeCode}
					<div class="flex flex-wrap items-end gap-2">
						<div class="min-w-0 flex-1 basis-56">
							{@render modelField(
								m.connect_model_optional(),
								m.connect_claude_code_decides(),
								() => claudeCodeModel,
								(value) => (claudeCodeModel = value)
							)}
						</div>
						{#if claudeCodeModel}
							<Button variant="ghost" onclick={() => (claudeCodeModel = '')}>
								{m.connect_clear_model()}
							</Button>
						{/if}
					</div>
				{:else}
					{@render modelField(
						m.connect_model(),
						m.connect_model_placeholder(),
						() => model,
						(value) => (model = value)
					)}
				{/if}
				<CodeBlock
					{samples}
					bind:selected={() => language[slot], (value) => value && language.pick(slot, value)}
				/>
				{#if isClaudeCode}
					<div class="grid gap-1 text-muted-foreground">
						<p>
							{keepBefore}<code>env</code>{keepMiddle}<code class="break-all">
								~/.claude/settings.json
							</code>{keepAfter}
						</p>
						{#if claudeCodeModel && !isClaudeModel(claudeCodeModel, aliases)}
							<p>{m.connect_claude_code_models()}</p>
						{/if}
					</div>
				{/if}
			</Tabs.Content>
		{/each}
	</Tabs.Root>
</div>
