<script lang="ts">
	import type { LucideIcon } from '@lucide/svelte';
	import type { Snippet } from 'svelte';
	import LogoMark from '#lib/components/brand/logo-mark.svelte';

	let {
		icon: Icon,
		title,
		description,
		children,
		snippet
	}: {
		icon: LucideIcon;
		title: string;
		description?: string;
		/** primary call-to-action rendered below the copy (e.g. a button) */
		children?: Snippet;
		/** mono hint set on the right, e.g. a CLI command or a config line */
		snippet?: Snippet;
	} = $props();
</script>

<div class="relative overflow-hidden tile p-8">
	<LogoMark
		class="pointer-events-none absolute -right-10 -bottom-12 size-56 text-foreground opacity-[0.05]"
	/>
	<div class="relative flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
		<div class="max-w-md min-w-0 space-y-2">
			<Icon class="size-5 text-muted-foreground" />
			<h2 class="pt-2 font-display text-xl display-type">{title}</h2>
			{#if description}
				<p class="text-sm text-muted-foreground">{description}</p>
			{/if}
			{#if children}
				<div class="flex flex-wrap items-center gap-2 pt-2">{@render children()}</div>
			{/if}
		</div>
		{#if snippet}
			<div class="mono-data text-muted-foreground md:text-right">{@render snippet()}</div>
		{/if}
	</div>
</div>
