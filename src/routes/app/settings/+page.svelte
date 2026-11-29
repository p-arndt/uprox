<script lang="ts">
	import { resolve } from '$app/paths';
	import { formatUsd } from '#lib/format.ts';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import SectionTitle from './section-title.svelte';
	import { SETTINGS_SECTIONS, type SettingsNavItem } from './settings-nav.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const s = $derived(data.settings);
	const onOff = (on: boolean) => (on ? 'on' : 'off');

	const rows = $derived([
		{
			href: 'app/settings/access',
			label: 'Access and security',
			value: [
				`token re-copy ${onOff(s.tokensRecopyableDefault)}`,
				...(data.oidcEnabled ? [`SSO signup ${onOff(s.ssoSignupEnabled)}`] : [])
			].join(' · ')
		},
		{
			href: 'app/settings/budgets',
			label: 'Budgets and alerts',
			value: [
				s.dailyBudgetUsd ? `${formatUsd(s.dailyBudgetUsd)} a day` : 'no daily ceiling',
				s.monthlyBudgetUsd ? `${formatUsd(s.monthlyBudgetUsd)} a month` : 'no monthly ceiling',
				s.budgetAlertsEnabled ? `alerts at ${s.budgetAlertThresholdPct}%` : 'alerts off'
			].join(' · ')
		},
		{
			href: 'app/settings/notifications',
			label: 'Notifications',
			value: 'Event matrix and webhooks'
		},
		{
			href: 'app/settings/caching',
			label: 'Caching',
			value: s.cacheTtlSeconds > 0 ? `${s.cacheTtlSeconds} s TTL` : 'off'
		},
		{
			href: 'app/settings/sandboxes',
			label: 'Sandboxes',
			value: s.sandboxEnabled
				? `on · ${s.sandboxMonthlyBudgetUsd > 0 ? formatUsd(s.sandboxMonthlyBudgetUsd) : 'no budget'} a month each`
				: 'off'
		},
		{
			href: 'app/settings/activity',
			label: 'Activity',
			value: 'Admin audit trail: tokens, projects, templates, pricing'
		}
	] satisfies { href: SettingsNavItem['href']; label: string; value: string }[]);

	const iconFor = (href: string) => SETTINGS_SECTIONS.find((s) => s.href === href)?.icon;
</script>

<div class="space-y-6">
	<SectionTitle
		title="General"
		description="The instance defaults at a glance. Open a section to change it."
	/>

	<div class="divide-y overflow-hidden tile">
		{#each rows as row (row.href)}
			{@const Icon = iconFor(row.href)}
			<a
				href={resolve(row.href)}
				class="flex items-center gap-3.5 px-4 py-3 transition-colors outline-none hover:bg-foreground/[0.03] focus-visible:bg-foreground/[0.04]"
			>
				{#if Icon}
					<span
						class="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-brand/12 text-brand-strong"
						aria-hidden="true"
					>
						<Icon class="size-4" strokeWidth={1.9} />
					</span>
				{/if}
				<span class="min-w-0 flex-1 space-y-0.5">
					<span class="block text-sm font-medium">{row.label}</span>
					<span class="block truncate text-xs text-muted-foreground">{row.value}</span>
				</span>
				<ChevronRight class="size-4 shrink-0 text-muted-foreground/70" />
			</a>
		{/each}
	</div>
</div>
