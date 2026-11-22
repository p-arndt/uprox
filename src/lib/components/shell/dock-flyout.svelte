<script lang="ts">
	import { resolve } from '$app/paths';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import { isNavActive, type NavSection } from '#lib/nav.ts';
	import { cn } from '#lib/utils.js';
	import type { ShellProject } from '#lib/server/shell.ts';
	import { untrack } from 'svelte';

	let {
		section,
		active,
		needsAttention,
		pathname,
		counts,
		projects
	}: {
		section: NavSection;
		/** the section holds the current page, so its dock icon is lit */
		active: boolean;
		needsAttention: boolean;
		pathname: string;
		counts: { projects: number; tokens: number };
		projects: ShellProject[];
	} = $props();

	/** Hover waits this long before opening, so a pointer crossing the dock stays quiet. */
	const OPEN_DELAY_MS = 120;
	/** Leaving closes after this long, which bridges the gap to the flyout. */
	const CLOSE_DELAY_MS = 150;

	let open = $state(false);
	// A hover-opened flyout closes when the pointer leaves; a click pins it open.
	let openedByHover = false;
	let openTimer: ReturnType<typeof setTimeout> | undefined;
	let closeTimer: ReturnType<typeof setTimeout> | undefined;

	// Navigating (a link, the palette, back) leaves the flyout's section behind.
	$effect(() => {
		void pathname;
		untrack(() => {
			clearTimeout(openTimer);
			clearTimeout(closeTimer);
			open = false;
			openedByHover = false;
		});
	});

	function onTriggerEnter(e: PointerEvent) {
		if (e.pointerType !== 'mouse') return;
		clearTimeout(closeTimer);
		if (open) return;
		openTimer = setTimeout(() => {
			if (open) return;
			openedByHover = true;
			open = true;
		}, OPEN_DELAY_MS);
	}

	function scheduleHoverClose(e: PointerEvent) {
		if (e.pointerType !== 'mouse') return;
		clearTimeout(openTimer);
		if (!openedByHover) return;
		clearTimeout(closeTimer);
		closeTimer = setTimeout(() => {
			open = false;
			openedByHover = false;
		}, CLOSE_DELAY_MS);
	}

	function onFlyoutEnter(e: PointerEvent) {
		if (e.pointerType !== 'mouse') return;
		clearTimeout(closeTimer);
	}

	// Arrow keys step through the flyout's links; Tab already works without them.
	function onFlyoutKeydown(e: KeyboardEvent) {
		if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
		const flyout = e.currentTarget as HTMLElement;
		const links = [...flyout.querySelectorAll<HTMLAnchorElement>('a[href]')];
		const index = links.indexOf(document.activeElement as HTMLAnchorElement);
		if (index === -1) return;
		e.preventDefault();
		const step = e.key === 'ArrowDown' ? 1 : -1;
		links[(index + step + links.length) % links.length]?.focus();
	}

	const needsAttentionLabel = $derived(
		needsAttention ? `${section.label}, needs attention` : section.label
	);
</script>

<Popover.Root bind:open>
	<Popover.Trigger>
		{#snippet child({ props })}
			<button
				{...props}
				type="button"
				aria-label={needsAttentionLabel}
				aria-haspopup="menu"
				aria-expanded={open}
				aria-current={active ? 'true' : undefined}
				onpointerenter={onTriggerEnter}
				onpointerleave={scheduleHoverClose}
				onclick={(e) => {
					// A click on a hover-opened flyout pins it rather than closing it.
					if (open && openedByHover) {
						openedByHover = false;
						clearTimeout(closeTimer);
						return;
					}
					clearTimeout(openTimer);
					(props.onclick as ((event: MouseEvent) => void) | undefined)?.(e);
				}}
				class={cn(
					'relative flex size-10 shrink-0 items-center justify-center rounded-[13px] transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring',
					active
						? 'bg-brand text-brand-foreground ring-4 ring-brand/12 hover:bg-brand hover:text-brand-foreground'
						: 'text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground'
				)}
			>
				<section.icon class="size-[18px]" strokeWidth={1.75} />
				{#if needsAttention}
					<span
						class="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-warning ring-2 ring-card"
						aria-hidden="true"
					></span>
				{/if}
			</button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content
		side="right"
		align="start"
		sideOffset={8}
		class="w-[220px] gap-0 rounded-[16px] border bg-popover p-1.5 shadow-[0_1px_2px_oklch(0.22_0.012_60/6%),0_14px_36px_-18px_oklch(0.22_0.012_60/28%)] ring-0 dark:shadow-[inset_0_1px_0_oklch(1_0_0/4%)]"
		onOpenAutoFocus={(e) => {
			// Hovering should not steal focus; a click or key open moves it into the flyout.
			if (openedByHover) e.preventDefault();
		}}
		onpointerenter={onFlyoutEnter}
		onpointerleave={scheduleHoverClose}
		onkeydown={onFlyoutKeydown}
	>
		<h2 class="px-3 pt-1.5 pb-2 font-display text-base display-type text-foreground">
			{section.label}
		</h2>

		<nav aria-label={section.label} class="flex flex-col gap-0.5">
			{#each section.items as item (item.href)}
				{@const current = isNavActive(pathname, item)}
				<a
					href={item.href}
					aria-current={current ? 'page' : undefined}
					class={cn(
						'flex h-9 items-center gap-2 rounded-xl px-3 text-[13.5px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
						current
							? 'bg-foreground/[0.07] font-semibold text-foreground'
							: 'font-medium text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground'
					)}
				>
					<span class="min-w-0 flex-1 truncate">{item.label}</span>
					{#if item.count}
						<span
							class={cn(
								'mono-data text-[11px]',
								current ? 'text-brand-strong' : 'text-muted-foreground'
							)}
						>
							{counts[item.count]}
						</span>
					{/if}
				</a>
			{/each}
		</nav>

		{#if section.label === 'Build' && projects.length > 0}
			<div class="mt-2 border-t px-3 pt-2.5 pb-1">
				<p class="mb-1.5 text-[11px] font-medium text-muted-foreground">Busiest this month</p>
				<ul class="flex flex-col gap-px">
					{#each projects as project (project.id)}
						<li>
							<a
								href={resolve('/app/projects/[id]', { id: project.id })}
								class="block truncate rounded-[10px] px-2 py-1.5 text-[13px] text-muted-foreground transition-colors outline-none hover:bg-foreground/[0.04] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
							>
								{project.name}
							</a>
						</li>
					{/each}
				</ul>
			</div>
		{/if}
	</Popover.Content>
</Popover.Root>
