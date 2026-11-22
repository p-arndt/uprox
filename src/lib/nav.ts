/**
 * The app shell's navigation: the dock sections, the Workspace gear, the ⌘K
 * command list, the mobile pill and the breadcrumb all read from this one config.
 */

import type { ResolvedPathname } from '$app/types';
import type { Component } from 'svelte';
import Activity from '@lucide/svelte/icons/activity';
import Cable from '@lucide/svelte/icons/cable';
import ChartColumn from '@lucide/svelte/icons/chart-column';
import Cpu from '@lucide/svelte/icons/cpu';
import FileStack from '@lucide/svelte/icons/file-stack';
import FlaskConical from '@lucide/svelte/icons/flask-conical';
import FolderKanban from '@lucide/svelte/icons/folder-kanban';
import Hammer from '@lucide/svelte/icons/hammer';
import KeyRound from '@lucide/svelte/icons/key-round';
import Layers from '@lucide/svelte/icons/layers';
import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
import Plug from '@lucide/svelte/icons/plug';
import ScrollText from '@lucide/svelte/icons/scroll-text';
import Settings from '@lucide/svelte/icons/settings';
import Users from '@lucide/svelte/icons/users';
import UsersRound from '@lucide/svelte/icons/users-round';
import { isOrgAdmin, type Actor } from '#lib/permissions.ts';
import { hrefWithScope } from '#lib/features/scope/scope.ts';

/** A figure the shell shows on the right of an item. Keys into the shell summary. */
export type NavCount = 'projects' | 'tokens';

export interface NavItem {
	href: ResolvedPathname;
	label: string;
	icon: Component;
	/** match the path exactly instead of as a prefix */
	exact?: boolean;
	/** the live figure shown in mono on the right of the item */
	count?: NavCount;
	/** hidden, not shown locked, from anyone who is not an Org admin */
	orgAdminOnly?: boolean;
	/** narrowed by the scope switcher, so links to it carry the current scope */
	scoped?: boolean;
}

export interface NavSection {
	label: string;
	/** the dock icon that stands for the whole section */
	icon: Component;
	items: NavItem[];
}

/** The sections whose dock icons open a flyout, top to bottom. */
export const DOCK_SECTIONS: NavSection[] = [
	{
		label: 'Monitor',
		icon: Activity,
		items: [
			{ href: '/app', label: 'Overview', icon: LayoutDashboard, exact: true, scoped: true },
			{ href: '/app/audit', label: 'Requests', icon: ScrollText, scoped: true },
			{ href: '/app/usage', label: 'Costs', icon: ChartColumn, scoped: true }
		]
	},
	{
		label: 'Build',
		icon: Hammer,
		// setup order: the project first, then the tokens that call it, then how to call it
		items: [
			{ href: '/app/projects', label: 'Projects', icon: FolderKanban, count: 'projects' },
			{ href: '/app/tokens', label: 'Tokens', icon: KeyRound, count: 'tokens', scoped: true },
			{ href: '/app/connect', label: 'Connect', icon: Cable },
			{ href: '/app/playground', label: 'Playground', icon: FlaskConical }
		]
	},
	{
		label: 'Platform',
		icon: Layers,
		items: [
			{ href: '/app/models', label: 'Models', icon: Cpu, scoped: true },
			{ href: '/app/providers', label: 'Providers', icon: Plug, orgAdminOnly: true },
			{ href: '/app/templates', label: 'Templates', icon: FileStack, orgAdminOnly: true }
		]
	}
];

/** Bound to the gear at the bottom of the dock. */
export const WORKSPACE_SECTION: NavSection = {
	label: 'Workspace',
	icon: Settings,
	items: [
		{ href: '/app/members', label: 'Members', icon: Users, orgAdminOnly: true },
		{ href: '/app/teams', label: 'Teams', icon: UsersRound },
		{ href: '/app/settings', label: 'Settings', icon: Settings, orgAdminOnly: true }
	]
};

/**
 * The sections an actor may open, with the items they may not open removed.
 * Sections left empty are dropped too. Members see a reduced nav (CONCEPT §3.3).
 */
export function visibleNavSections(sections: NavSection[], actor: Actor): NavSection[] {
	const admin = isOrgAdmin(actor.role);
	return sections
		.map((section) => ({
			...section,
			items: section.items.filter((item) => admin || !item.orgAdminOnly)
		}))
		.filter((section) => section.items.length > 0);
}

/**
 * The sections with their scoped links pointed at the current scope. Items that
 * are not scoped keep their href, so Org-global pages never inherit a scope.
 */
export function carryScope(sections: NavSection[], search: string): NavSection[] {
	if (!search) return sections;
	return sections.map((section) => ({
		...section,
		items: section.items.map((item) =>
			item.scoped ? { ...item, href: hrefWithScope(item.href, search) as ResolvedPathname } : item
		)
	}));
}

/** Every section, in the order the ⌘K palette and the mobile pill list them. */
export const NAV_SECTIONS: NavSection[] = [...DOCK_SECTIONS, WORKSPACE_SECTION];

export const NAV_ITEMS: NavItem[] = NAV_SECTIONS.flatMap((s) => s.items);

/** Whether a nav item is the current page (or, for prefix items, one below it). */
export function isNavActive(pathname: string, item: Pick<NavItem, 'href' | 'exact'>): boolean {
	// a carried scope adds a query string to the href; the page is the path alone
	const path = item.href.split('?')[0] ?? item.href;
	return item.exact ? pathname === path : pathname.startsWith(path);
}

/**
 * The nav entry a path sits under. On a detail page this is the *list* it
 * belongs to, which is what the breadcrumb links back up to.
 */
export function navItemFor<T extends Pick<NavItem, 'href' | 'exact'>>(
	pathname: string,
	items: T[]
): T | undefined {
	return items.find((item) => isNavActive(pathname, item));
}

/** The section that contains a path, or undefined for a path outside the nav. */
export function navSectionFor(
	pathname: string,
	sections: NavSection[] = NAV_SECTIONS
): NavSection | undefined {
	return sections.find((section) => navItemFor(pathname, section.items));
}
