<script lang="ts">
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import type { ShellBudget } from '#lib/server/shell.ts';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Moon from '@lucide/svelte/icons/moon';
	import Sun from '@lucide/svelte/icons/sun';
	import { toggleMode } from 'mode-watcher';
	import BudgetMeter from './budget-meter.svelte';
	import { cn } from '#lib/utils.js';

	let {
		name,
		email,
		version,
		budget,
		side = 'right',
		expanded = false,
		onSignOut
	}: {
		name: string;
		email: string;
		version: string;
		/** the instance budget; when set, a thin ring draws around the avatar */
		budget: ShellBudget | null;
		side?: 'top' | 'right';
		/** the trigger widens to a row with the name and email beside the avatar */
		expanded?: boolean;
		onSignOut: () => void;
	} = $props();

	const initials = $derived(
		name
			.split(' ')
			.map((part) => part[0])
			.join('')
			.slice(0, 2)
			.toUpperCase() || 'U'
	);

	// Radius 18 in a 40-unit box: the ring clears the 32px avatar by 2px.
	const RING_RADIUS = 18;
	const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
	const ringPct = $derived(
		budget && budget.budgetUsd > 0 ? Math.min(100, (budget.spentUsd / budget.budgetUsd) * 100) : 0
	);
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger>
		{#snippet child({ props })}
			<button
				{...props}
				type="button"
				aria-label={`Account menu for ${name}`}
				class={cn(
					'group flex shrink-0 items-center gap-2.5 outline-none focus-visible:ring-2 focus-visible:ring-ring',
					expanded
						? 'w-full rounded-[13px] p-0.5 pr-2 text-left transition-colors hover:bg-foreground/[0.06] data-[state=open]:bg-foreground/[0.06]'
						: 'rounded-full'
				)}
			>
				<span class="relative flex size-10 shrink-0 items-center justify-center">
					{#if budget}
						<svg
							class="pointer-events-none absolute inset-0 size-10 -rotate-90"
							viewBox="0 0 40 40"
							aria-hidden="true"
						>
							<circle
								cx="20"
								cy="20"
								r={RING_RADIUS}
								fill="none"
								stroke-width="2"
								class="stroke-muted"
							/>
							<circle
								cx="20"
								cy="20"
								r={RING_RADIUS}
								fill="none"
								stroke-width="2"
								stroke-linecap="round"
								class={budget.level === 'ok' ? 'stroke-brand-strong' : 'stroke-warning'}
								stroke-dasharray={RING_CIRCUMFERENCE}
								stroke-dashoffset={RING_CIRCUMFERENCE * (1 - ringPct / 100)}
							/>
						</svg>
					{/if}
					<span
						class="flex size-8 items-center justify-center rounded-full bg-muted text-[11px] font-semibold text-foreground transition-colors group-hover:bg-foreground/10 group-data-[state=open]:bg-foreground/10"
					>
						{initials}
					</span>
				</span>
				{#if expanded}
					<span class="min-w-0 flex-1">
						<span class="block truncate text-[13px] font-medium text-foreground">{name}</span>
						<span class="block truncate text-[11px] text-muted-foreground">{email}</span>
					</span>
				{/if}
			</button>
		{/snippet}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content {side} align="end" sideOffset={8} class="w-56">
		<DropdownMenu.Label class="font-normal">
			<span class="block truncate text-sm font-medium">{name}</span>
			<span class="block truncate text-xs text-muted-foreground">{email}</span>
		</DropdownMenu.Label>
		<DropdownMenu.Separator />
		<BudgetMeter {budget} />
		<DropdownMenu.Separator />
		<DropdownMenu.Item onSelect={() => toggleMode()}>
			<Sun class="size-4 dark:hidden" />
			<Moon class="hidden size-4 dark:block" />
			Toggle theme
		</DropdownMenu.Item>
		<DropdownMenu.Item onSelect={onSignOut}>
			<LogOut class="size-4" />
			Sign out
		</DropdownMenu.Item>
		<DropdownMenu.Separator />
		<DropdownMenu.Label class="mono-data font-normal text-muted-foreground">
			uprox v{version}
		</DropdownMenu.Label>
	</DropdownMenu.Content>
</DropdownMenu.Root>
