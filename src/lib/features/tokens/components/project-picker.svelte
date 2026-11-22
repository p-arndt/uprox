<script lang="ts">
	import * as Popover from '#lib/components/ui/popover/index.js';
	import * as Command from '#lib/components/ui/command/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { formatDateTime } from '#lib/format.ts';
	import {
		DEFAULT_PROJECT_NAME,
		SANDBOX_CHOICE,
		SANDBOX_CHOICE_LABEL,
		projectPickerOptions
	} from '#lib/features/tokens/token-helpers.ts';
	import Check from '@lucide/svelte/icons/check';
	import ChevronsUpDown from '@lucide/svelte/icons/chevrons-up-down';
	import Plus from '@lucide/svelte/icons/plus';

	// A searchable project select for the token form. A plain select can't cope
	// with dozens of projects, and creating a project inline saves a detour
	// through the projects page just to file one token.

	let {
		id,
		name,
		value = $bindable(''),
		projects,
		canCreate = false,
		sandbox = false,
		fallbackDefault = true
	}: {
		id?: string;
		name: string;
		value?: string;
		projects: { id: string; name: string; createdAt?: Date | string }[];
		/** whether the user may create projects (projects:manage) */
		canCreate?: boolean;
		/** offer the caller's personal sandbox as the first choice */
		sandbox?: boolean;
		/**
		 * offer "Default" as the '' choice when no Default project is listed. Off when
		 * the list is narrowed to one team, where '' would file into another team.
		 */
		fallbackDefault?: boolean;
	} = $props();

	let open = $state(false);
	let search = $state('');
	let creating = $state(false);
	// 'new' swaps the list for a name field, so creating doesn't depend on
	// discovering that typing into the search offers it
	let mode = $state<'pick' | 'new'>('pick');
	let newName = $state('');
	let error = $state('');
	// Created here but not yet in `projects`: the page data refreshes only after
	// the token itself is saved, and reloading earlier would wipe the form.
	let created = $state<{ id: string; name: string; createdAt?: string }[]>([]);

	const options = $derived.by(() => {
		// the form action invalidates the page data while this picker is still
		// mounted, so a project created here can arrive in `projects` too
		const known = new Set(projects.map((s) => s.id));
		const pending = created.filter((c) => !known.has(c.id));
		const all = projectPickerOptions([...projects, ...pending]);
		// '' makes the server file the token under Default, creating it on first use
		const withDefault =
			!fallbackDefault || all.some((o) => o.name === DEFAULT_PROJECT_NAME)
				? all
				: [{ id: '', name: DEFAULT_PROJECT_NAME, duplicate: false }, ...all];
		return sandbox
			? [{ id: SANDBOX_CHOICE, name: SANDBOX_CHOICE_LABEL, duplicate: false }, ...withDefault]
			: withDefault;
	});
	const selectedLabel = $derived(options.find((o) => o.id === value)?.name ?? 'Default');
	const trimmed = $derived(search.trim());
	const canOfferCreate = $derived(
		canCreate &&
			trimmed !== '' &&
			!options.some((o) => o.name.toLowerCase() === trimmed.toLowerCase())
	);

	$effect(() => {
		if (!open) {
			mode = 'pick';
			error = '';
		}
	});

	async function createProject(projectName: string) {
		if (!projectName.trim()) return;
		creating = true;
		error = '';
		try {
			const res = await fetch('/api/projects', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ name: projectName.trim() })
			});
			const body = await res.json().catch(() => ({}));
			if (!res.ok) {
				error = body.message ?? body.error ?? 'Could not create the project';
				return;
			}
			created = [...created, { id: body.id, name: body.name, createdAt: body.createdAt }];
			value = body.id;
			search = '';
			newName = '';
			open = false;
		} finally {
			creating = false;
		}
	}
</script>

<input type="hidden" {name} {value} />

<Popover.Root bind:open>
	<Popover.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
				{id}
				variant="outline"
				role="combobox"
				aria-expanded={open}
				class="w-full justify-between font-normal"
			>
				<span class="truncate">{selectedLabel}</span>
				<ChevronsUpDown class="size-4 shrink-0 text-muted-foreground" />
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content align="start" class="w-(--bits-popover-anchor-width) min-w-64 p-0">
		{#if mode === 'new'}
			<div class="space-y-3 p-3">
				<p class="text-sm font-medium">New project</p>
				<Input
					bind:value={newName}
					placeholder="e.g. support-agent"
					autofocus
					onkeydown={(e) => {
						// Enter would otherwise submit the surrounding token form
						if (e.key === 'Enter') {
							e.preventDefault();
							createProject(newName);
						}
					}}
				/>
				<p class="text-xs text-muted-foreground">Limits can be set later on the project page.</p>
				{#if error}
					<p class="text-xs text-destructive">{error}</p>
				{/if}
				<div class="flex justify-end gap-2">
					<Button type="button" variant="ghost" size="sm" onclick={() => (mode = 'pick')}>
						Back
					</Button>
					<Button
						type="button"
						size="sm"
						disabled={creating || !newName.trim()}
						onclick={() => createProject(newName)}
					>
						Create
					</Button>
				</div>
			</div>
		{:else}
			<Command.Root>
				<Command.Input bind:value={search} placeholder="Search projects…" />
				<Command.List class="max-h-64">
					<Command.Empty>
						{canCreate ? 'No match — create it below.' : 'No project found.'}
					</Command.Empty>
					{#each options as o (o.id)}
						<Command.Item
							value="{o.name} {o.id}"
							onSelect={() => {
								value = o.id;
								open = false;
							}}
						>
							<Check class="size-4 shrink-0 {o.id === value ? '' : 'invisible'}" />
							<span class="min-w-0 flex-1 truncate">{o.name}</span>
							{#if o.duplicate && o.createdAt}
								<span class="shrink-0 text-xs text-muted-foreground">
									created {formatDateTime(o.createdAt)}
								</span>
							{/if}
						</Command.Item>
					{/each}
					{#if canCreate}
						<!-- forceMount: the search filter must never hide it, and as an item it
						     stays reachable with the arrow keys like every other option -->
						<div class="-mx-1 mt-1 border-t px-1 pt-1">
							<Command.Item
								value="__create-project__"
								forceMount
								disabled={creating}
								onSelect={() => {
									if (canOfferCreate) createProject(trimmed);
									else {
										newName = '';
										mode = 'new';
									}
								}}
								class="font-medium"
							>
								<Plus class="size-4" />
								{canOfferCreate ? `Create project “${trimmed}”` : 'New project…'}
							</Command.Item>
						</div>
					{/if}
				</Command.List>
				{#if error}
					<p class="border-t px-3 py-2 text-xs text-destructive">{error}</p>
				{/if}
			</Command.Root>
		{/if}
	</Popover.Content>
</Popover.Root>
