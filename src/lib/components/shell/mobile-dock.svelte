<script lang="ts">
	import { resolve } from '$app/paths';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { isNavActive, type NavSection } from '#lib/nav.ts';
	import { cn } from '#lib/utils.js';
	import type { ShellBudget, ShellProject } from '#lib/server/shell.ts';
	import AccountMenu from './account-menu.svelte';

	let {
		sections,
		activeLabel,
		attentionLabels,
		counts,
		pathname,
		projects,
		budget,
		name,
		email,
		version,
		onSignOut
	}: {
		sections: NavSection[];
		activeLabel: string | undefined;
		attentionLabels: string[];
		counts: { projects: number; tokens: number };
		pathname: string;
		projects: ShellProject[];
		budget: ShellBudget | null;
		name: string;
		email: string;
		version: string;
		onSignOut: () => void;
	} = $props();

	/** the section whose sheet is open; null while the pill is the only thing shown */
	let openLabel = $state<string | null>(null);
	const openSection = $derived(sections.find((s) => s.label === openLabel));
</script>

<nav
	aria-label="Sections"
	class="fixed bottom-3 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-full border bg-card p-1.5 shadow-[0_1px_2px_oklch(0.22_0.012_60/6%),0_12px_32px_-14px_oklch(0.22_0.012_60/30%)] md:hidden dark:shadow-[inset_0_1px_0_oklch(1_0_0/4%)]"
>
	{#each sections as section (section.label)}
		{@const active = section.label === activeLabel}
		{@const needsAttention = attentionLabels.includes(section.label)}
		<button
			type="button"
			aria-label={needsAttention ? `${section.label}, needs attention` : section.label}
			aria-haspopup="dialog"
			aria-current={active ? 'true' : undefined}
			onclick={() => (openLabel = section.label)}
			class={cn(
				'relative flex size-10 items-center justify-center rounded-full text-muted-foreground transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
				active ? 'bg-brand text-brand-foreground ring-4 ring-brand/12' : 'hover:text-foreground'
			)}
		>
			<section.icon class="size-[18px]" strokeWidth={1.75} />
			{#if needsAttention}
				<span
					class="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-warning ring-2 ring-card"
					aria-hidden="true"
				></span>
			{/if}
		</button>
	{/each}

	<div class="ml-1">
		<AccountMenu side="top" {budget} {name} {email} {version} {onSignOut} />
	</div>
</nav>

<Sheet.Root
	open={openSection !== undefined}
	onOpenChange={(next) => {
		if (!next) openLabel = null;
	}}
>
	<Sheet.Content side="bottom" class="max-h-[80dvh] gap-0 rounded-t-[18px] p-0">
		{#if openSection}
			<Sheet.Header class="px-5 pt-5 pb-3">
				<Sheet.Title class="font-display text-lg display-type">{openSection.label}</Sheet.Title>
				<Sheet.Description class="sr-only">Pages in {openSection.label}</Sheet.Description>
			</Sheet.Header>
			<nav aria-label={openSection.label} class="overflow-y-auto px-3 pb-6">
				<ul class="flex flex-col gap-0.5">
					{#each openSection.items as item (item.href)}
						{@const active = isNavActive(pathname, item)}
						<li>
							<a
								href={item.href}
								aria-current={active ? 'page' : undefined}
								onclick={() => (openLabel = null)}
								class={cn(
									'flex h-11 items-center gap-2 rounded-[12px] px-3 text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring',
									active
										? 'bg-foreground/[0.07] font-semibold text-foreground'
										: 'font-medium text-muted-foreground'
								)}
							>
								<span class="min-w-0 flex-1 truncate">{item.label}</span>
								{#if item.count}
									<span
										class={cn(
											'mono-data text-[11px]',
											active ? 'text-brand-strong' : 'text-muted-foreground'
										)}
									>
										{counts[item.count]}
									</span>
								{/if}
							</a>
						</li>
					{/each}
				</ul>

				{#if openSection.label === 'Build' && projects.length > 0}
					<p class="mt-5 mb-1.5 px-3 text-[11px] font-medium text-muted-foreground">
						Busiest this month
					</p>
					<ul class="flex flex-col gap-px">
						{#each projects as project (project.id)}
							<li>
								<a
									href={resolve('/app/projects/[id]', { id: project.id })}
									onclick={() => (openLabel = null)}
									class="block truncate rounded-[10px] px-3 py-2 text-[14px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
								>
									{project.name}
								</a>
							</li>
						{/each}
					</ul>
				{/if}
			</nav>
		{/if}
	</Sheet.Content>
</Sheet.Root>
