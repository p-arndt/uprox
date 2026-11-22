<script lang="ts">
	import { enhance } from '$app/forms';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import FormError from '#lib/components/form/form-error.svelte';
	import { formatUsd } from '#lib/format.ts';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import Layers from '@lucide/svelte/icons/layers';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Plus from '@lucide/svelte/icons/plus';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import EnvironmentForm, { type EnvironmentFormValues } from './environment-form.svelte';
	import {
		inlineLimitsFromRow,
		type InlineLimitRow
	} from '#lib/features/templates/inline-limits.ts';
	import type {
		InstanceDefaults,
		ProjectLayerRow
	} from '#lib/features/templates/effective-config.ts';

	/** one environment row as the project page loads it */
	export interface EnvironmentListItem {
		id: string;
		name: string;
		slug: string;
		isDefault: boolean;
		providerSecretId: string | null;
		upstreamKeyLabel: string | null;
		tokenCount: number;
		monthSpendUsd: number;
		allowedProviders: string[] | null;
		allowedModels: string[] | null;
		preferredProvider: string | null;
		rateLimitPerMinute: number | null;
		dailyBudgetUsd: string | null;
		monthlyBudgetUsd: string | null;
		cacheTtlSeconds: number | null;
	}

	let {
		environments,
		project,
		templates,
		providers,
		secretOptions,
		defaults,
		modelSuggestions,
		canManage,
		form
	}: {
		environments: EnvironmentListItem[];
		project: ProjectLayerRow;
		templates: (InlineLimitRow & { id: string; name: string })[];
		providers: { id: string; label: string }[];
		secretOptions: {
			id: string;
			providerLabel: string;
			label: string | null;
			hint: string | null;
		}[];
		defaults: InstanceDefaults;
		modelSuggestions: string[];
		canManage: boolean;
		/** the page's last form result, to show errors in the dialog that submitted it */
		form: { action?: string; message?: string | null; success?: boolean } | null | undefined;
	} = $props();

	type Dialog = 'create' | 'edit' | 'rename' | null;
	let openDialog = $state<Dialog>(null);
	let target = $state<EnvironmentListItem | null>(null);
	let pending = $state(false);
	let deleteOpen = $state(false);

	const errorFor = (action: string) =>
		form?.action === action && form.message ? form.message : null;

	// Rebuilt from the saved row each time a dialog opens, so a cancelled edit
	// does not linger.
	const editValues = $derived<EnvironmentFormValues>(
		target
			? {
					id: target.id,
					name: target.name,
					providerSecretId: target.providerSecretId ?? '',
					...inlineLimitsFromRow(target)
				}
			: { name: '', providerSecretId: '', ...inlineLimitsFromRow({}) }
	);

	function open(kind: Exclude<Dialog, null>, env: EnvironmentListItem | null = null) {
		target = env;
		openDialog = kind;
	}

	$effect(() => {
		if (form?.success) openDialog = null;
	});
</script>

<section class="space-y-3">
	<div class="flex flex-wrap items-end justify-between gap-3">
		<div class="space-y-1">
			<h2 class="text-sm font-medium">Environments</h2>
			<p class="text-sm text-muted-foreground">
				Deployment stages of this project. Each has its own tokens, limits, budget and upstream key.
			</p>
		</div>
		{#if canManage}
			<Button size="sm" onclick={() => open('create')}
				><Plus class="size-4" /> New environment</Button
			>
		{/if}
	</div>

	<div class="data-table">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>Name</Table.Head>
					<Table.Head>Upstream key</Table.Head>
					<Table.Head data-numeric>Tokens</Table.Head>
					<Table.Head data-numeric>Month spend</Table.Head>
					<Table.Head class="w-12"><span class="sr-only">Actions</span></Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each environments as env (env.id)}
					<Table.Row class="group">
						<Table.Cell>
							<div class="flex items-center gap-2">
								<Layers class="size-4 text-muted-foreground" />
								<span class="font-medium">{env.name}</span>
								{#if env.isDefault}
									<Badge variant="secondary">Default</Badge>
								{/if}
							</div>
							<div class="font-mono text-xs text-muted-foreground">{env.slug}</div>
						</Table.Cell>
						<Table.Cell class="text-muted-foreground">
							{env.upstreamKeyLabel ?? 'Each provider’s default key'}
						</Table.Cell>
						<Table.Cell data-numeric class={env.tokenCount === 0 ? 'text-muted-foreground' : ''}>
							{env.tokenCount}
						</Table.Cell>
						<Table.Cell data-numeric class="text-muted-foreground">
							{formatUsd(env.monthSpendUsd)}
						</Table.Cell>
						<Table.Cell class="w-12">
							{#if canManage}
								<DropdownMenu.Root>
									<DropdownMenu.Trigger>
										{#snippet child({ props })}
											<Button
												{...props}
												variant="ghost"
												size="icon"
												class="size-8 text-muted-foreground opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:text-foreground data-[state=open]:opacity-100 pointer-coarse:opacity-100"
												aria-label={`Actions for environment ${env.name}`}
											>
												<Ellipsis class="size-4" />
											</Button>
										{/snippet}
									</DropdownMenu.Trigger>
									<DropdownMenu.Content align="end" class="min-w-44">
										<DropdownMenu.Item onSelect={() => open('rename', env)}>
											<Pencil /> Rename
										</DropdownMenu.Item>
										<DropdownMenu.Item onSelect={() => open('edit', env)}>
											<SlidersHorizontal /> Edit limits
										</DropdownMenu.Item>
										{#if !env.isDefault}
											<DropdownMenu.Separator />
											<DropdownMenu.Item
												variant="destructive"
												onSelect={() => {
													target = env;
													deleteOpen = true;
												}}
											>
												<Trash2 /> Delete
											</DropdownMenu.Item>
										{/if}
									</DropdownMenu.Content>
								</DropdownMenu.Root>
							{/if}
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
</section>

{#if canManage}
	<Dialog.Root
		open={openDialog === 'create'}
		onOpenChange={(v) => {
			if (!v) openDialog = null;
		}}
	>
		<Dialog.Content class="max-h-[88vh] overflow-y-auto sm:max-w-lg">
			<Dialog.Header>
				<Dialog.Title>New environment</Dialog.Title>
				<Dialog.Description>
					Tokens can be filed under it. It starts with the project's limits and inherits what it
					leaves blank.
				</Dialog.Description>
			</Dialog.Header>
			{#if openDialog === 'create'}
				<EnvironmentForm
					action="?/createEnvironment"
					submitLabel="Create environment"
					idPrefix="env-create"
					values={{ name: '', providerSecretId: '', ...inlineLimitsFromRow({}) }}
					{project}
					{templates}
					{providers}
					{secretOptions}
					{defaults}
					{modelSuggestions}
					message={errorFor('createEnvironment')}
				/>
			{/if}
		</Dialog.Content>
	</Dialog.Root>

	<Dialog.Root
		open={openDialog === 'edit'}
		onOpenChange={(v) => {
			if (!v) openDialog = null;
		}}
	>
		<Dialog.Content class="max-h-[88vh] overflow-y-auto sm:max-w-lg">
			<Dialog.Header>
				<Dialog.Title>Edit “{target?.name}” limits</Dialog.Title>
				<Dialog.Description>
					Blank fields inherit from the project. Tokens in this environment follow these changes at
					once.
				</Dialog.Description>
			</Dialog.Header>
			{#if openDialog === 'edit' && target}
				<EnvironmentForm
					action="?/updateEnvironment"
					submitLabel="Save changes"
					idPrefix="env-edit-{target.id}"
					values={editValues}
					{project}
					{templates}
					{providers}
					{secretOptions}
					{defaults}
					{modelSuggestions}
					message={errorFor('updateEnvironment')}
				/>
			{/if}
		</Dialog.Content>
	</Dialog.Root>

	<Dialog.Root
		open={openDialog === 'rename'}
		onOpenChange={(v) => {
			if (!v) openDialog = null;
		}}
	>
		<Dialog.Content class="sm:max-w-md">
			<Dialog.Header>
				<Dialog.Title>Rename environment</Dialog.Title>
				<Dialog.Description>
					The slug stays the same, so the API and existing tokens keep working.
				</Dialog.Description>
			</Dialog.Header>
			{#if openDialog === 'rename' && target}
				<form
					method="post"
					action="?/renameEnvironment"
					class="space-y-4"
					use:enhance={() => {
						pending = true;
						return async ({ update }) => {
							try {
								await update({ reset: false });
							} finally {
								pending = false;
							}
						};
					}}
				>
					<input type="hidden" name="id" value={target.id} />
					<div class="space-y-2">
						<Label for="env-rename-{target.id}">Name</Label>
						<Input id="env-rename-{target.id}" name="name" value={target.name} required />
					</div>
					<FormError message={errorFor('renameEnvironment')} />
					<Dialog.Footer>
						<Button type="submit" disabled={pending}>
							{#if pending}<Spinner />{/if}
							Rename
						</Button>
					</Dialog.Footer>
				</form>
			{/if}
		</Dialog.Content>
	</Dialog.Root>

	<AlertDialog.Root bind:open={deleteOpen}>
		<AlertDialog.Content>
			<AlertDialog.Header>
				<AlertDialog.Title>Delete “{target?.name}”?</AlertDialog.Title>
				<AlertDialog.Description>
					{target?.tokenCount
						? `Its ${target.tokenCount} active token${target.tokenCount === 1 ? '' : 's'} will be revoked.`
						: 'It has no active tokens.'} Usage history is kept.
				</AlertDialog.Description>
			</AlertDialog.Header>
			<AlertDialog.Footer>
				<AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
				<form
					method="post"
					action="?/deleteEnvironment"
					use:enhance={() => {
						pending = true;
						return async ({ update }) => {
							await update();
							pending = false;
							deleteOpen = false;
						};
					}}
				>
					<input type="hidden" name="id" value={target?.id ?? ''} />
					<AlertDialog.Action type="submit" variant="destructive" disabled={pending}>
						{pending ? 'Deleting…' : 'Delete environment'}
					</AlertDialog.Action>
				</form>
			</AlertDialog.Footer>
		</AlertDialog.Content>
	</AlertDialog.Root>
{/if}
