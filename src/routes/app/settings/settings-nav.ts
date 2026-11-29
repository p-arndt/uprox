import type { Component } from 'svelte';
import Bell from '@lucide/svelte/icons/bell';
import DatabaseZap from '@lucide/svelte/icons/database-zap';
import FlaskConical from '@lucide/svelte/icons/flask-conical';
import History from '@lucide/svelte/icons/history';
import ShieldCheck from '@lucide/svelte/icons/shield-check';
import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
import Wallet from '@lucide/svelte/icons/wallet';

export interface SettingsNavItem {
	href:
		| 'app/settings'
		| 'app/settings/access'
		| 'app/settings/budgets'
		| 'app/settings/notifications'
		| 'app/settings/caching'
		| 'app/settings/sandboxes'
		| 'app/settings/activity';
	label: string;
	icon: Component;
}

/** The settings side nav and the General overview read the same list, so they never disagree. */
export const SETTINGS_SECTIONS: SettingsNavItem[] = [
	{ href: 'app/settings', label: 'General', icon: SlidersHorizontal },
	{ href: 'app/settings/access', label: 'Access and security', icon: ShieldCheck },
	{ href: 'app/settings/budgets', label: 'Budgets and alerts', icon: Wallet },
	{ href: 'app/settings/notifications', label: 'Notifications', icon: Bell },
	{ href: 'app/settings/caching', label: 'Caching', icon: DatabaseZap },
	{ href: 'app/settings/sandboxes', label: 'Sandboxes', icon: FlaskConical },
	{ href: 'app/settings/activity', label: 'Activity', icon: History }
];
