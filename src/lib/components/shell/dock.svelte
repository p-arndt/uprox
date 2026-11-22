<script lang="ts">
	import { resolve } from '$app/paths';
	import LogoMark from '#lib/components/brand/logo-mark.svelte';
	import type { NavSection } from '#lib/nav.ts';
	import type { ShellBudget, ShellProject } from '#lib/server/shell.ts';
	import AccountMenu from './account-menu.svelte';
	import DockFlyout from './dock-flyout.svelte';

	let {
		sections,
		workspace,
		activeLabel,
		pathname,
		attentionLabels,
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
</script>

<!-- Rendered on md+ only; the phone gets the floating pill in mobile-dock. -->
<nav
	aria-label="Sections"
	class="fixed top-3 bottom-3 left-3 z-40 hidden w-[60px] flex-col items-center gap-1.5 rounded-[20px] border bg-card py-3 shadow-[0_1px_2px_oklch(0.22_0.012_60/6%),0_14px_36px_-18px_oklch(0.22_0.012_60/28%)] md:flex dark:shadow-[inset_0_1px_0_oklch(1_0_0/4%)]"
>
	<a
		href={resolve('app')}
		aria-label="uprox home"
		class="mb-1 flex size-10 items-center justify-center rounded-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
	>
		<LogoMark class="size-7" />
	</a>

	<div class="my-1 h-px w-6 bg-border" aria-hidden="true"></div>

	{#each sections as section (section.label)}
		<DockFlyout {...sectionProps(section)} />
	{/each}

	<div class="flex-1"></div>

	{#if workspace}
		<DockFlyout {...sectionProps(workspace)} />
	{/if}

	<div class="mt-1">
		<AccountMenu side="right" {budget} {name} {email} {version} {onSignOut} />
	</div>
</nav>
