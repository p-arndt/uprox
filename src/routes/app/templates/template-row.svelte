<script lang="ts">
	import { enhance } from '$app/forms';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import {
		accessText,
		budgetShort,
		DELETE_TEMPLATE_DESCRIPTION,
		rateShort
	} from './template-display';
	import type { PageData } from './$types';

	// One template as a table row: what it allows and limits.

	let {
		template: p,
		canManage,
		onEdit
	}: {
		template: PageData['templates'][number];
		canManage: boolean;
		onEdit: () => void;
	} = $props();

	let deleteOpen = $state(false);
	let pending = $state(false);
</script>

<Table.Row class="group relative">
	<Table.Cell class="font-medium">{p.name}</Table.Cell>
	<Table.Cell class="text-muted-foreground">
		<span class="block max-w-72 truncate" title={accessText(p.allowedProviders, p.allowedModels)}>
			{accessText(p.allowedProviders, p.allowedModels)}
		</span>
	</Table.Cell>
	<Table.Cell data-numeric class="hidden text-muted-foreground md:table-cell">
		{rateShort(p.rateLimitPerMinute)}
	</Table.Cell>
	<Table.Cell data-numeric class="hidden text-muted-foreground md:table-cell">
		{budgetShort(p.dailyBudgetUsd, p.monthlyBudgetUsd)}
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
							class="relative z-10 size-8 text-muted-foreground opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:text-foreground data-[state=open]:opacity-100 pointer-coarse:opacity-100"
							aria-label={`Actions for template ${p.name}`}
						>
							<Ellipsis class="size-4" />
						</Button>
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Content align="end" class="min-w-40">
					<DropdownMenu.Item onSelect={onEdit}>
						<Pencil /> Edit
					</DropdownMenu.Item>
					<DropdownMenu.Separator />
					<DropdownMenu.Item variant="destructive" onSelect={() => (deleteOpen = true)}>
						<Trash2 /> Delete
					</DropdownMenu.Item>
				</DropdownMenu.Content>
			</DropdownMenu.Root>

			<AlertDialog.Root bind:open={deleteOpen}>
				<AlertDialog.Content>
					<AlertDialog.Header>
						<AlertDialog.Title>Delete “{p.name}”?</AlertDialog.Title>
						<AlertDialog.Description>{DELETE_TEMPLATE_DESCRIPTION}</AlertDialog.Description>
					</AlertDialog.Header>
					<AlertDialog.Footer>
						<AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
						<form
							method="post"
							action="?/delete"
							use:enhance={() => {
								pending = true;
								return async ({ update }) => {
									await update();
									pending = false;
									deleteOpen = false;
								};
							}}
						>
							<input type="hidden" name="id" value={p.id} />
							<AlertDialog.Action type="submit" variant="destructive" disabled={pending}>
								{pending ? 'Deleting…' : 'Delete template'}
							</AlertDialog.Action>
						</form>
					</AlertDialog.Footer>
				</AlertDialog.Content>
			</AlertDialog.Root>
		{/if}
	</Table.Cell>
</Table.Row>
