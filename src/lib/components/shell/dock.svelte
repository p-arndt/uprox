<script lang="ts">
	import { resolve } from '$app/paths';
	import LogoMark from '#lib/components/brand/logo-mark.svelte';
	import type { NavSection } from '#lib/nav.ts';
	import type { ShellBudget, ShellProject } from '#lib/server/shell.ts';
	import AccountMenu from './account-menu.svelte';
	import DockFlyout from './dock-flyout.svelte';
	import { isNavActive } from '#lib/nav.ts';
	import { cn } from '#lib/utils.js';
	import PanelLeftClose from '@lucide/svelte/icons/panel-left-close';
	import PanelLeftOpen from '@lucide/svelte/icons/panel-left-open';

	let {
		sections,
		workspace,
		activeLabel,
		pathname,
		attentionLabels,
		expanded,
		onToggle,
		modKey,
		counts,
		projects,
		budget,
		name,
		email,
		version,
		onSignOut
	}: {
		/** the dock sections the viewer may open, in order */
		sections: NavSection[];
		/** the Workspace gear's section, absent when the viewer has no items in it */
		workspace?: NavSection;
		/** the section the current page sits in; its dock icon is lit */
		activeLabel: string | undefined;
		pathname: string;
		/** sections with something to look at, shown as an amber dot */
		attentionLabels: string[];
		/** labels and every section's links shown inline instead of icon flyouts */
		expanded: boolean;
		onToggle: () => void;
		/** the shortcut modifier for the toggle hint; empty until mounted */
		modKey: string;
		counts: { projects: number; tokens: number };
		projects: ShellProject[];
		budget: ShellBudget | null;
		name: string;
		email: string;
		version: string;
		onSignOut: () => void;
	} = $props();

	const sectionProps = (section: NavSection) => ({
		section,
		active: section.label === activeLabel,
		needsAttention: attentionLabels.includes(section.label),
		pathname,
		counts,
		projects
	});

	const toggleLabel = $derived(expanded ? 'Collapse sidebar' : 'Expand sidebar');
	const toggleHint = $derived(modKey ? `${toggleLabel} (${modKey}B)` : toggleLabel);
</script>

{#snippet sectionList(section: NavSection)}
	<div class="flex flex-col gap-0.5">
		<h2
			class="flex items-center gap-1.5 px-3 pt-1 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase"
		>
			{section.label}
			{#if attentionLabels.includes(section.label)}
				<span class="size-1.5 rounded-full bg-warning" aria-hidden="true"></span>
				<span class="sr-only">, needs attention</span>
			{/if}
		</h2>
		{#each section.items as item (item.href)}
			{@const current = isNavActive(pathname, item)}
			<a
				href={item.href}
				aria-current={current ? 'page' : undefined}
				class={cn(
					'flex h-9 items-center gap-2.5 rounded-xl px-3 text-[13.5px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
					current
						? 'bg-brand font-semibold text-brand-foreground'
						: 'font-medium text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground'
				)}
			>
				<item.icon class="size-4 shrink-0" strokeWidth={1.75} />
				<span class="min-w-0 flex-1 truncate">{item.label}</span>
				{#if item.count}
					<span
						class={cn(
							'mono-data text-[11px]',
							current ? 'text-brand-foreground/80' : 'text-muted-foreground'
						)}
					>
						{counts[item.count]}
					</span>
				{/if}
			</a>
		{/each}
	</div>
{/snippet}

<!-- Rendered on md+ only; the phone gets the floating pill in mobile-dock. -->
<nav
	aria-label="Sections"
	class={cn(
		'group/dock fixed top-3 bottom-3 left-3 z-40 hidden flex-col gap-1.5 rounded-[20px] border bg-card py-3 shadow-[0_1px_2px_oklch(0.22_0.012_60/6%),0_14px_36px_-18px_oklch(0.22_0.012_60/28%)] transition-[width] duration-200 md:flex dark:shadow-[inset_0_1px_0_oklch(1_0_0/4%)]',
		expanded ? 'w-[232px] items-stretch px-2.5' : 'w-[60px] items-center'
	)}
>
	{#if expanded}
		<div class="mb-1 flex h-10 shrink-0 items-center gap-1">
			<a
				href={resolve('app')}
				aria-label="uprox home"
				class="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-[13px] px-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
			>
				<LogoMark class="size-7 shrink-0" />
				<span class="font-display text-lg display-type text-foreground">uprox</span>
			</a>
			<button
				type="button"
				onclick={onToggle}
				aria-label={toggleLabel}
				aria-expanded={expanded}
				title={toggleHint}
				class="flex size-9 shrink-0 items-center justify-center rounded-[11px] text-muted-foreground transition-colors outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
			>
				<PanelLeftClose class="size-[18px]" strokeWidth={1.75} />
			</button>
		</div>
	{:else}
		<!-- Collapsed, the logo is the expand control: hovering the dock swaps it for the panel icon. -->
		<button
			type="button"
			onclick={onToggle}
			aria-label={toggleLabel}
			aria-expanded={expanded}
			title={toggleHint}
			class="group/toggle relative mb-1 flex size-10 shrink-0 items-center justify-center rounded-[13px] text-muted-foreground transition-colors outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
		>
			<LogoMark
				class="size-7 transition-all duration-200 group-hover/dock:scale-75 group-hover/dock:opacity-0 group-focus-visible/toggle:scale-75 group-focus-visible/toggle:opacity-0"
			/>
			<PanelLeftOpen
				class="absolute size-[18px] scale-75 opacity-0 transition-all duration-200 group-hover/dock:scale-100 group-hover/dock:opacity-100 group-focus-visible/toggle:scale-100 group-focus-visible/toggle:opacity-100"
				strokeWidth={1.75}
			/>
		</button>
	{/if}

	<div class={cn('my-1 h-px bg-border', expanded ? 'mx-1.5' : 'w-6')} aria-hidden="true"></div>

	{#if expanded}
		<div class="-mx-2.5 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-2.5">
			{#each sections as section (section.label)}
				{@render sectionList(section)}
			{/each}
			<div class="flex-1"></div>
			{#if workspace}
				{@render sectionList(workspace)}
			{/if}
		</div>
	{:else}
		{#each sections as section (section.label)}
			<DockFlyout {...sectionProps(section)} />
		{/each}

		<div class="flex-1"></div>

		{#if workspace}
			<DockFlyout {...sectionProps(workspace)} />
		{/if}
	{/if}

	<div class="mt-1">
		<AccountMenu side="right" {expanded} {budget} {name} {email} {version} {onSignOut} />
	</div>
</nav>
