<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import PageHeader from '#lib/components/layout/page-header.svelte';
	import PageShell from '#lib/components/layout/page-shell.svelte';
	import { cn } from '#lib/utils.js';
	import { SETTINGS_SECTIONS } from './settings-nav.ts';

	let { children } = $props();
</script>

<PageShell width="default">
	<PageHeader title="Settings" description="Org-wide gateway defaults." />

	<div class="flex flex-col gap-6 md:flex-row md:items-start md:gap-10">
		<!-- A column on wide screens; a horizontal scroller under md. -->
		<nav aria-label="Settings sections" class="md:sticky md:top-6 md:w-52 md:shrink-0">
			<ul class="flex gap-1 overflow-x-auto pb-1 md:flex-col md:overflow-visible md:pb-0">
				{#each SETTINGS_SECTIONS as section (section.href)}
					{@const href = resolve(section.href)}
					{@const current = page.url.pathname === href}
					<li class="shrink-0">
						<a
							{href}
							aria-current={current ? 'page' : undefined}
							class={cn(
								'flex h-9 items-center gap-2.5 rounded-xl px-2.5 text-[13px] whitespace-nowrap transition-colors',
								current
									? 'bg-foreground/[0.07] font-semibold text-foreground'
									: 'text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground'
							)}
						>
							<section.icon class="size-4 shrink-0" strokeWidth={1.75} />
							{section.label}
						</a>
					</li>
				{/each}
			</ul>
		</nav>

		<div class="min-w-0 flex-1">
			{@render children()}
		</div>
	</div>
</PageShell>
