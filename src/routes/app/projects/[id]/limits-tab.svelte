<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import Pencil from '@lucide/svelte/icons/pencil';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import type { LimitsMatrix, MatrixLevelId } from './limits-chain.ts';

	// One matrix: settings down, the levels that set them across. The first column stays
	// put while the tile scrolls sideways on narrow screens.
	let {
		matrix,
		canManage,
		onEditProject,
		onEditEnvironment
	}: {
		matrix: LimitsMatrix;
		canManage: boolean;
		onEditProject: () => void;
		onEditEnvironment: () => void;
	} = $props();

	const EDITABLE: Partial<Record<MatrixLevelId, { label: string; open: () => void }>> = $derived({
		project: { label: 'Edit project limits', open: onEditProject },
		environment: { label: 'Edit environment limits', open: onEditEnvironment }
	});
</script>

<div class="space-y-2">
	<div class="overflow-x-auto tile">
		<table class="w-full min-w-[44rem] border-separate border-spacing-0 text-sm">
			<thead>
				<tr class="text-left text-xs text-muted-foreground">
					<th
						scope="col"
						class="sticky left-0 z-10 w-44 border-b bg-card py-2.5 pr-3 pl-5 font-medium"
					>
						Setting
					</th>
					{#each matrix.levels as level (level.id)}
						{@const edit = canManage ? EDITABLE[level.id] : undefined}
						<th scope="col" class="border-b px-3 py-2.5 font-medium whitespace-nowrap">
							<span class="inline-flex items-center gap-1">
								{level.label}
								{#if edit}
									<Button
										variant="ghost"
										size="icon-xs"
										aria-label={edit.label}
										title={edit.label}
										onclick={edit.open}
									>
										{#if level.id === 'project'}
											<Pencil />
										{:else}
											<SlidersHorizontal />
										{/if}
									</Button>
								{/if}
							</span>
						</th>
					{/each}
					<th
						scope="col"
						class="border-b px-3 py-2.5 font-medium whitespace-nowrap text-foreground"
					>
						Effective
					</th>
				</tr>
			</thead>
			<tbody>
				{#each matrix.rows as row (row.key)}
					<tr>
						<th
							scope="row"
							class="sticky left-0 z-10 border-b bg-card py-2.5 pr-3 pl-5 text-left font-normal whitespace-nowrap"
						>
							{row.label}
						</th>
						{#each matrix.levels as level (level.id)}
							{@const value = row.cells[level.id]}
							<td
								class="border-b px-3 py-2.5 align-top {row.numeric
									? 'font-mono text-[12.5px]'
									: ''}"
							>
								{#if value}
									{value}
								{:else}
									<span class="text-muted-foreground/50">—</span>
								{/if}
							</td>
						{/each}
						<td class="border-b px-3 py-2.5 align-top">
							<div class="font-semibold {row.numeric ? 'font-mono text-[12.5px]' : ''}">
								{row.effective}
							</div>
							{#if row.effectiveFrom}
								<div class="text-[11px] text-muted-foreground">from {row.effectiveFrom}</div>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	<p class="px-1 text-xs text-muted-foreground">
		Budgets are pools, not inherited: every ceiling that is set applies; Effective shows the
		strictest.
	</p>
</div>
