<script lang="ts">
	import { resolve } from '$app/paths';
	import { formatUsd } from '#lib/format.ts';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import SectionTitle from './section-title.svelte';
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
	] as const);
</script>

<div class="space-y-6">
	<SectionTitle
		title="General"
		description="The instance defaults at a glance. Open a section to change it."
	/>

	<div class="divide-y tile">
		{#each rows as row (row.href)}
			<a
				href={resolve(row.href)}
				class="flex items-center justify-between gap-4 px-4 py-3 transition-colors first:rounded-t-2xl last:rounded-b-2xl hover:bg-foreground/[0.03]"
			>
				<span class="min-w-0 space-y-0.5">
					<span class="block text-sm font-medium">{row.label}</span>
					<span class="block truncate mono-data text-xs text-muted-foreground">{row.value}</span>
				</span>
				<ChevronRight class="size-4 shrink-0 text-muted-foreground" />
			</a>
		{/each}
	</div>
</div>
