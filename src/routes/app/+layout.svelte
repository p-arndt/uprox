<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import MobileDock from '#lib/components/shell/mobile-dock.svelte';
	import Dock from '#lib/components/shell/dock.svelte';
	import ScopeSwitcher from '#lib/components/shell/scope-switcher.svelte';
	import TopBar from '#lib/components/shell/top-bar.svelte';
	import { persistDockExpanded } from '#lib/dock-state.ts';
	import { cn } from '#lib/utils.js';
	import * as Command from '#lib/components/ui/command/index.js';
	import { Toaster } from '#lib/components/ui/sonner/index.js';
	import {
		NAV_ITEMS,
		NAV_SECTIONS,
		WORKSPACE_SECTION,
		carryScope,
		navItemFor,
		navSectionFor,
		visibleNavSections
	} from '#lib/nav.ts';
	import { scopeSearch } from '#lib/features/scope/scope.ts';

	let { data, children } = $props();

	let cmdOpen = $state(false);
	// Seeded once from the cookie; the toggle owns it from then on.
	// svelte-ignore state_referenced_locally
	let dockExpanded = $state(data.dockExpanded);

	function toggleDock() {
		dockExpanded = !dockExpanded;
		persistDockExpanded(dockExpanded);
	}
	let signOutForm: HTMLFormElement | undefined = $state();

	// Hidden, not locked: a member never gets the Org-admin items, not even greyed out.
	// Scoped links carry the current scope, so moving between Overview, Requests,
	// Costs and Tokens keeps the team, project and environment the user picked.
	const sections = $derived(
		carryScope(visibleNavSections(NAV_SECTIONS, data.actor), scopeSearch(page.url.searchParams))
	);
	const dockSections = $derived(sections.filter((s) => s.label !== WORKSPACE_SECTION.label));
	const workspaceSection = $derived(sections.find((s) => s.label === WORKSPACE_SECTION.label));

	// The shortcut hint names the modifier the viewer actually has. Decided on
	// mount: the server can't know the platform, and a wrong guess would flash.
	let modKey = $state('');
	onMount(() => {
		const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
		modKey = /mac|iphone|ipad/i.test(nav.userAgentData?.platform ?? nav.platform) ? '⌘' : 'Ctrl';
	});

	function onKeydown(e: KeyboardEvent) {
		if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
			e.preventDefault();
			cmdOpen = !cmdOpen;
		}
		if (e.key === 'b' && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
			e.preventDefault();
			toggleDock();
		}
	}

	function go(href: ResolvedPathname) {
		cmdOpen = false;
		goto(href);
	}

	const pathname = $derived(page.url.pathname);
	// The section drives the dock highlight; the page and section form the breadcrumb.
	const currentSection = $derived(navSectionFor(pathname));
	const currentItem = $derived(navItemFor(pathname, NAV_ITEMS));
	// Detail pages return a `crumb` from their load (the entity's own name). Its
	// presence is what distinguishes "on the list" from "one level below it".
	const crumb = $derived(page.data.crumb as string | undefined);
	// Expiring tokens are a Build concern: the fix lives on the Tokens page.
	const attentionLabels = $derived(data.shell.attention.expiringTokens > 0 ? ['Build'] : []);
	const signOut = () => signOutForm?.requestSubmit();
</script>

<svelte:window onkeydown={onKeydown} />

<Toaster richColors closeButton />

<Command.Dialog bind:open={cmdOpen}>
	<Command.Input placeholder="Jump to a page…" />
	<Command.List>
		<Command.Empty>No results found.</Command.Empty>
		{#each sections as section (section.label)}
			<Command.Group heading={section.label}>
				{#each section.items as item (item.href)}
					<Command.Item value={item.label} onSelect={() => go(item.href)}>
						<item.icon class="size-4" />
						<span>{item.label}</span>
					</Command.Item>
				{/each}
			</Command.Group>
		{/each}
	</Command.List>
</Command.Dialog>

<form method="post" action="/signout" class="hidden" bind:this={signOutForm}></form>

<Dock
	sections={dockSections}
	workspace={workspaceSection}
	activeLabel={currentSection?.label}
	{pathname}
	{attentionLabels}
	expanded={dockExpanded}
	onToggle={toggleDock}
	{modKey}
	counts={data.shell.counts}
	projects={data.shell.projects}
	budget={data.shell.budget}
	name={data.user.name}
	email={data.user.email}
	version={data.version}
	onSignOut={signOut}
/>

<MobileDock
	{sections}
	activeLabel={currentSection?.label}
	{attentionLabels}
	counts={data.shell.counts}
	{pathname}
	projects={data.shell.projects}
	budget={data.shell.budget}
	name={data.user.name}
	email={data.user.email}
	version={data.version}
	onSignOut={signOut}
/>

<!-- The content column is offset by the dock only: 12px inset + dock (60px or 232px) + 12px gap. -->
<div
	class={cn(
		'flex min-h-dvh min-w-0 flex-col pb-28 transition-[padding] duration-200 md:pb-6',
		dockExpanded ? 'md:pl-[256px]' : 'md:pl-[84px]'
	)}
>
	<div class="mx-auto flex w-full max-w-[1440px] min-w-0 flex-1 flex-col px-4 md:px-6">
		<TopBar
			section={currentSection}
			item={currentItem}
			{crumb}
			{modKey}
			onSearch={() => (cmdOpen = true)}
		>
			{#snippet scope()}
				{#if data.scoped && data.scopeOptions}
					<ScopeSwitcher options={data.scopeOptions} scope={data.scope} />
				{/if}
			{/snippet}
		</TopBar>
		<!-- Wide content (filter rows, tables) scrolls inside the column, never the page. -->
		<div class="flex min-w-0 flex-1 flex-col overflow-x-auto pt-2 pb-6">
			{@render children?.()}
		</div>
	</div>
</div>
