<script lang="ts" module>
	/** the fields the row shows; the page passes its full row through to onEdit */
	interface ProjectRowData {
		id: string;
		name: string;
		type: string;
		description: string | null;
		createdAt: Date | string;
		activeTokenCount: number;
	}
</script>

<script lang="ts" generics="T extends ProjectRowData">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { formatDateTime, formatUsd, relativeTime } from '#lib/format.ts';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { deleteProjectDescription, projectTypeLabel } from './project-display';

	let {
		project,
		spend,
		canManage,
		onEdit
	}: {
		project: T;
		/** month-to-date cost in USD */
		spend: number;
		canManage: boolean;
		onEdit: (project: T) => void;
	} = $props();

	let deleteOpen = $state(false);
	let pending = $state(false);
</script>

<Table.Row class="group relative">
	<Table.Cell>
		<!-- the link's ::after covers the whole row, so the row is clickable -->
		<a
			href={resolve('/app/projects/[id]', { id: project.id })}
			class="font-medium after:absolute after:inset-0 hover:underline"
		>
			{project.name}
		</a>
		{#if project.description}
			<div class="text-xs text-muted-foreground">{project.description}</div>
		{/if}
	</Table.Cell>
	<Table.Cell>
		<Badge variant="secondary">{projectTypeLabel(project.type)}</Badge>
	</Table.Cell>
	<Table.Cell data-numeric class={project.activeTokenCount === 0 ? 'text-muted-foreground' : ''}>
		{project.activeTokenCount}
	</Table.Cell>
	<Table.Cell data-numeric class="text-muted-foreground">{formatUsd(spend)}</Table.Cell>
	<Table.Cell class="text-muted-foreground">
		<time
			datetime={new Date(project.createdAt).toISOString()}
			title={formatDateTime(project.createdAt)}
		>
			{relativeTime(project.createdAt)}
		</time>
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
							aria-label={`Actions for project ${project.name}`}
						>
							<Ellipsis class="size-4" />
						</Button>
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Content align="end" class="min-w-40">
					<DropdownMenu.Item onSelect={() => onEdit(project)}>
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
						<AlertDialog.Title>Delete “{project.name}”?</AlertDialog.Title>
						<AlertDialog.Description>
							{deleteProjectDescription(project.activeTokenCount, project.name)}
						</AlertDialog.Description>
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
							<input type="hidden" name="id" value={project.id} />
							<AlertDialog.Action type="submit" variant="destructive" disabled={pending}>
								{pending ? 'Deleting…' : 'Delete project'}
							</AlertDialog.Action>
						</form>
					</AlertDialog.Footer>
				</AlertDialog.Content>
			</AlertDialog.Root>
		{/if}
	</Table.Cell>
</Table.Row>
