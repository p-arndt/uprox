<script lang="ts">
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import * as Table from '#lib/components/ui/table/index.js';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import type { TemplateFormValues } from '#lib/features/templates/components/template-form.svelte';
	import { inlineLimitsFromRow } from '#lib/features/templates/inline-limits.ts';
	import { can } from '#lib/permissions.ts';
	import ShieldHalf from '@lucide/svelte/icons/shield-half';
	import Plus from '@lucide/svelte/icons/plus';
	import { Button } from '#lib/components/ui/button/index.js';
	import CreateTemplateDialog from './create-template-dialog.svelte';
	import EditTemplateDialog from './edit-template-dialog.svelte';
	import TemplateRow from './template-row.svelte';
	import { templatesSummary } from './template-display';

	let { data, form } = $props();
	let open = $state(false);
	let editing = $state<TemplateFormValues | null>(null);

	const canManage = $derived(can(data.actor, 'templates:manage'));

	const SUCCESS = {
		create: 'Template created',
		update: 'Template saved',
		delete: 'Template deleted'
	};

	// An error belongs inline in the dialog that submitted it while that dialog
	// is open; anything else (a failed delete) is a toast. Kept apart from `form`
	// so reopening a dialog doesn't show the previous attempt's error.
	let dialogError = $state<{ action: 'create' | 'update'; message: string } | null>(null);
	const errorFor = (action: 'create' | 'update') =>
		dialogError?.action === action ? dialogError.message : undefined;

	$effect(() => {
		void open;
		void editing?.id;
		untrack(() => (dialogError = null));
	});

	$effect(() => {
		const f = form;
		if (!f) return;
		untrack(() => {
			if ('success' in f) {
				if (f.action === 'create') open = false;
				if (f.action === 'update') editing = null;
				toast.success(SUCCESS[f.action]);
				if ('warning' in f && f.warning) toast.warning(f.warning);
				return;
			}
			const inDialog = (f.action === 'create' && open) || (f.action === 'update' && editing);
			if (inDialog) dialogError = { action: f.action, message: f.message };
			else toast.error(f.message);
		});
	});
</script>

<PageShell width="default">
	<PageHeader title="Templates">
		{#snippet description()}
			Reusable limits and access rules. Forms for teams, projects, environments and tokens can apply
			a template: they copy its values, and later edits to the template change nothing else.
		{/snippet}
		{#snippet meta()}
			{templatesSummary(data.templates.length)}
		{/snippet}
		{#snippet action()}
			{#if canManage}
				<CreateTemplateDialog
					bind:open
					providers={data.providers}
					modelSuggestions={data.modelSuggestions}
					message={errorFor('create')}
				/>
			{/if}
		{/snippet}
	</PageHeader>

	{#if data.templates.length === 0}
		<EmptyState
			icon={ShieldHalf}
			title="No templates yet"
			description="A template saves a set of limits you can copy into teams, projects and tokens."
		>
			{#if canManage}
				<Button onclick={() => (open = true)}><Plus class="size-4" /> Add a template</Button>
			{/if}
		</EmptyState>
	{:else}
		<div class="data-table">
			<div class="overflow-x-auto">
				<Table.Root>
					<Table.Header>
						<Table.Row class="hover:bg-transparent">
							<Table.Head>Template</Table.Head>
							<Table.Head>Allows</Table.Head>
							<Table.Head data-numeric class="hidden md:table-cell">Rate</Table.Head>
							<Table.Head data-numeric class="hidden md:table-cell">Budget</Table.Head>
							<Table.Head class="w-10"></Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each data.templates as p (p.id)}
							<TemplateRow
								template={p}
								{canManage}
								onEdit={() =>
									(editing = {
										id: p.id,
										name: p.name,
										...inlineLimitsFromRow(p),
										// a template's rate limit is always set (0 = unlimited)
										rateLimitPerMinute: p.rateLimitPerMinute
									})}
							/>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
		</div>
	{/if}
</PageShell>

<EditTemplateDialog
	{editing}
	providers={data.providers}
	modelSuggestions={data.modelSuggestions}
	message={errorFor('update')}
	onClose={() => (editing = null)}
/>
