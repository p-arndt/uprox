<script lang="ts">
	import { resolve } from '$app/paths';
	import LogoMark from '#lib/components/brand/logo-mark.svelte';
	import * as Breadcrumb from '#lib/components/ui/breadcrumb/index.js';
	import type { NavItem, NavSection } from '#lib/nav.ts';
	import type { Snippet } from 'svelte';
	import Search from '@lucide/svelte/icons/search';
	import NotificationBell from '#lib/features/notifications/notification-bell.svelte';

	let {
		section,
		item,
		crumb,
		modKey,
		onSearch,
		scope
	}: {
		/** the section the page sits in: the first breadcrumb segment */
		section: NavSection | undefined;
		/** the page within the section; undefined off the nav */
		item: NavItem | undefined;
		/** the entity name on a detail page; its presence adds the last segment */
		crumb: string | undefined;
		modKey: string;
		onSearch: () => void;
		/** the scope switcher, rendered after the breadcrumb on scoped pages */
		scope?: Snippet;
	} = $props();

	// Each section opens on its first page, so the section crumb links there.
	const sectionHref = $derived(section?.items[0]?.href);
</script>

<!--
	Transparent and borderless: it sits on the canvas, so the floating dock stays
	the only surface.
-->
<header class="flex h-14 min-w-0 shrink-0 items-center gap-2">
	<a
		href={resolve('app')}
		aria-label="uprox home"
		class="flex size-9 shrink-0 items-center justify-center rounded-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden"
	>
		<LogoMark class="size-6" />
	</a>

	{#if section || crumb}
		<Breadcrumb.Root class="min-w-0 flex-1 md:flex-none">
			<Breadcrumb.List class="flex-nowrap text-[13px]">
				{#if section && sectionHref}
					<Breadcrumb.Item class="hidden sm:block">
						<Breadcrumb.Link href={sectionHref}>{section.label}</Breadcrumb.Link>
					</Breadcrumb.Item>
					<Breadcrumb.Separator class="hidden sm:block" />
				{/if}
				{#if item}
					<Breadcrumb.Item class={crumb ? 'hidden sm:block' : 'min-w-0'}>
						{#if crumb}
							<Breadcrumb.Link href={item.href}>{item.label}</Breadcrumb.Link>
						{:else}
							<Breadcrumb.Page class="truncate">{item.label}</Breadcrumb.Page>
						{/if}
					</Breadcrumb.Item>
				{/if}
				{#if crumb}
					<Breadcrumb.Separator class={item ? 'hidden sm:block' : 'hidden'} />
					<Breadcrumb.Item class="min-w-0">
						<Breadcrumb.Page class="max-w-[40vw] truncate">{crumb}</Breadcrumb.Page>
					</Breadcrumb.Item>
				{/if}
			</Breadcrumb.List>
		</Breadcrumb.Root>
	{/if}

	{@render scope?.()}

	<button
		type="button"
		aria-label="Jump to a page"
		onclick={onSearch}
		class="ml-auto flex h-9 w-9 shrink-0 items-center justify-center gap-2 rounded-[12px] border bg-card px-0 text-[13px] text-muted-foreground shadow-[0_1px_2px_oklch(0.22_0.012_60/5%)] transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring sm:w-64 sm:justify-start sm:px-2.5 dark:shadow-none"
	>
		<Search class="size-3.5 shrink-0" />
		<span class="hidden flex-1 truncate text-left sm:block">Search or jump to…</span>
		{#if modKey}
			<kbd
				class="hidden rounded-md border bg-background px-1.5 py-px mono-data text-[10px] leading-4 text-muted-foreground sm:inline"
				>{modKey} K</kbd
			>
		{/if}
	</button>

	<NotificationBell />
</header>
