/**
 * The console's navigation. Sidebar, mobile menu and command palette read from here, so
 * a page a user may not open appears in none of them.
 */

import type { Component } from 'svelte';
import type { ResolvedPathname } from '$app/types';
import { m } from '#lib/paraglide/messages.js';
import type { Permission } from '#lib/permissions.ts';
import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
import Boxes from '@lucide/svelte/icons/boxes';
import ChartColumn from '@lucide/svelte/icons/chart-column';
import Folder from '@lucide/svelte/icons/folder';
import KeyRound from '@lucide/svelte/icons/key-round';
import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
import Network from '@lucide/svelte/icons/network';
import Plug from '@lucide/svelte/icons/plug';
import ScrollText from '@lucide/svelte/icons/scroll-text';
import Settings from '@lucide/svelte/icons/settings';
import Plus from '@lucide/svelte/icons/plus';
import Users from '@lucide/svelte/icons/users';

export interface NavItem {
	href: ResolvedPathname;
	label: string;
	icon: Component;
	/** match the path exactly instead of as a prefix */
	exact?: boolean;
	/** holding one of these on any scope shows the item; without it everybody sees it */
	anyOf?: readonly Permission[];
	/** only while teams are visible at all */
	teams?: boolean;
	/** reached through its parent page and the command palette, not the sidebar */
	paletteOnly?: boolean;
}

export interface NavSection {
	label: string;
	items: NavItem[];
}

export interface NavAccess {
	/** what the user holds on any scope */
	permissions: readonly { permission: string }[];
	showTeams: boolean;
}

/** Opens the page with its "new" dialog. */
function action(label: string, href: string, anyOf: Permission[]): NavItem {
	return { href: href as ResolvedPathname, label, icon: Plus, anyOf, paletteOnly: true };
}

const navSections = (): NavSection[] => [
	{
		label: m.nav_traffic(),
		items: [
			{
				href: '/app',
				label: m.nav_overview(),
				icon: LayoutDashboard,
				exact: true,
				anyOf: ['usage.read']
			},
			{
				href: '/app/requests' as ResolvedPathname,
				label: m.nav_requests(),
				icon: ArrowLeftRight,
				anyOf: ['requests.read']
			},
			{ href: '/app/usage', label: m.nav_usage(), icon: ChartColumn, anyOf: ['usage.read'] }
		]
	},
	{
		label: m.nav_access(),
		items: [
			{
				href: '/app/projects' as ResolvedPathname,
				label: m.nav_projects(),
				icon: Folder,
				anyOf: ['tokens.read']
			},
			{ href: '/app/tokens', label: m.nav_tokens(), icon: KeyRound, anyOf: ['tokens.read'] },
			action(m.nav_new_project(), '/app/projects?new=1', ['projects.write']),
			action(m.nav_new_token(), '/app/tokens?new=1', ['tokens.write.own', 'tokens.write.any'])
		]
	},
	{
		label: m.nav_upstream(),
		items: [
			{ href: '/app/models' as ResolvedPathname, label: m.nav_models(), icon: Boxes },
			{
				href: '/app/connections' as ResolvedPathname,
				label: m.nav_connections(),
				icon: Plug,
				anyOf: ['connections.write']
			},
			action(m.nav_connect_provider(), '/app/connections?new=1', ['connections.write'])
		]
	},
	{
		label: m.nav_organization(),
		items: [
			{
				href: '/app/teams' as ResolvedPathname,
				label: m.nav_teams(),
				icon: Network,
				teams: true
			},
			{ href: '/app/members', label: m.nav_members(), icon: Users, anyOf: ['members.write'] },
			{
				href: '/app/settings',
				label: m.nav_settings(),
				icon: Settings,
				anyOf: ['settings.write', 'limits.write']
			},
			{
				href: '/app/settings/audit' as ResolvedPathname,
				label: m.nav_audit_log(),
				icon: ScrollText,
				anyOf: ['members.write'],
				paletteOnly: true
			},
			action(m.nav_invite_member(), '/app/members?new=1', ['members.write'])
		]
	}
];

export const navItems = (): NavItem[] => navSections().flatMap((s) => s.items);

/** The sections this user gets, without empty ones. */
export function visibleSections(access: NavAccess): NavSection[] {
	const held = new Set(access.permissions.map((p) => p.permission));
	return navSections()
		.map((section) => ({
			...section,
			items: section.items.filter(
				(item) =>
					(!item.teams || access.showTeams) && (!item.anyOf || item.anyOf.some((p) => held.has(p)))
			)
		}))
		.filter((section) => section.items.length > 0);
}

/** Whether a nav item is the current page or, unless it is exact, one below it. */
export function isNavActive(pathname: string, item: Pick<NavItem, 'href' | 'exact'>): boolean {
	return pathname === item.href || (!item.exact && pathname.startsWith(`${item.href}/`));
}

/** The nav entry a path sits under: on a detail page, the list it belongs to. */
export function navItemFor<T extends Pick<NavItem, 'href' | 'exact'>>(
	pathname: string,
	items: T[]
): T | undefined {
	return items.find((item) => isNavActive(pathname, item));
}
