<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { isNavActive, type NavSection } from '#lib/nav.ts';

	let {
		sections,
		pathname,
		onNavigate
	}: { sections: NavSection[]; pathname: string; onNavigate?: () => void } = $props();
</script>

<nav aria-label={m.nav_list_label()} class="flex flex-col gap-5 px-3">
	{#each sections as section (section.label)}
		<ul aria-label={section.label} class="grid gap-0.5">
			{#each section.items.filter((item) => !item.paletteOnly) as item (item.href)}
				{const active = $derived(isNavActive(pathname, item))}
				<li>
					<a
						href={item.href}
						aria-current={active ? 'page' : undefined}
						onclick={onNavigate}
						class="flex h-8 items-center gap-2.5 rounded-lg px-2.5 font-medium pointer-coarse:h-11 {active
							? 'bg-raised text-foreground shadow-xs ring-1 ring-foreground/8'
							: 'text-muted-foreground hover:bg-foreground/5 hover:text-foreground'}"
					>
						<item.icon class="size-4 shrink-0 {active ? 'text-primary' : ''}" aria-hidden="true" />
						{item.label}
					</a>
				</li>
			{/each}
		</ul>
	{/each}
</nav>
