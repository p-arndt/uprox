<script lang="ts">
	export interface LinkTab {
		label: string;
		/** already resolved */
		href: string;
		current: boolean;
	}

	// Views with an address of their own, so these are links and not a tab widget.
	let { label, tabs }: { label: string; tabs: LinkTab[] } = $props();
</script>

<nav
	aria-label={label}
	class="-mt-3 flex gap-x-6 overflow-x-auto overflow-y-hidden shadow-[inset_0_-1px_var(--rule)]"
>
	{#each tabs as tab (tab.href)}
		<!-- eslint-disable svelte/no-navigation-without-resolve -- callers pass resolved paths -->
		<a
			href={tab.href}
			aria-current={tab.current ? 'page' : undefined}
			data-sveltekit-reset={false}
			class="flex min-h-10 shrink-0 items-center border-b-2 font-medium -outline-offset-2! pointer-coarse:min-h-11 {tab.current
				? 'border-foreground text-foreground'
				: 'border-transparent text-muted-foreground hover:text-foreground'}"
		>
			{tab.label}
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	{/each}
</nav>
