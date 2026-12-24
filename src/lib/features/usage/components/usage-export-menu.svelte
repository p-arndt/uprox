<script lang="ts">
	import type { ResolvedPathname } from '$app/types';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import type { UsageView } from '#lib/features/usage/view.svelte.ts';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';

	// The file holds what is on screen: same range, grouping and filters.
	let { view, exportPath }: { view: UsageView; exportPath: ResolvedPathname } = $props();

	const SHAPES = [
		{ shape: 'breakdown', label: 'Totals per row' },
		{ shape: 'timeseries', label: 'Values over time' }
	] as const;
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger>
		{#snippet child({ props })}
			<Button {...props} variant="outline" class="border-edge pointer-coarse:min-h-11">
				Export CSV
				<ChevronDown class="text-muted-foreground" />
			</Button>
		{/snippet}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content align="end" class="w-auto">
		{#each SHAPES as { shape, label } (shape)}
			<DropdownMenu.Item>
				{#snippet child({ props })}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- exportPath is resolved -->
					<a {...props} href={view.exportHref(exportPath, shape)} download>{label}</a>
				{/snippet}
			</DropdownMenu.Item>
		{/each}
	</DropdownMenu.Content>
</DropdownMenu.Root>
