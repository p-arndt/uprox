<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import { cn } from '#lib/utils.js';

	let { children } = $props();

	const SECTIONS = [
		{ href: 'app/settings', label: 'General' },
		{ href: 'app/settings/access', label: 'Access and security' },
		{ href: 'app/settings/budgets', label: 'Budgets and alerts' },
		{ href: 'app/settings/notifications', label: 'Notifications' },
		{ href: 'app/settings/caching', label: 'Caching' },
		{ href: 'app/settings/sandboxes', label: 'Sandboxes' },
		{ href: 'app/settings/activity', label: 'Activity' }
	] as const;
</script>

<PageShell width="default">
	<PageHeader title="Settings" description="Org-wide gateway defaults." />

	<div class="flex flex-col gap-6 md:flex-row md:items-start md:gap-10">
		<!-- A column on wide screens; a horizontal scroller under md. -->
		<nav aria-label="Settings sections" class="md:sticky md:top-6 md:w-48 md:shrink-0">
			<ul class="flex gap-1 overflow-x-auto pb-1 md:flex-col md:overflow-visible md:pb-0">
				{#each SECTIONS as section (section.href)}
					{@const href = resolve(section.href)}
					{@const current = page.url.pathname === href}
					<li class="shrink-0">
						<a
							{href}
							aria-current={current ? 'page' : undefined}
							class={cn(
								'flex h-8 items-center rounded-lg px-3 text-[13px] whitespace-nowrap transition-colors',
								current
									? 'bg-foreground/[0.07] font-semibold text-foreground'
									: 'text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground'
							)}>{section.label}</a
						>
					</li>
				{/each}
			</ul>
		</nav>

		<div class="min-w-0 flex-1">
			{@render children()}
		</div>
	</div>
</PageShell>
