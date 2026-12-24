<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import Wordmark from '$lib/components/brand/wordmark.svelte';
	import StatusMark from '$lib/components/data/status-mark.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Sheet from '$lib/components/ui/sheet/index.js';
	import { visibleSections, type NavAccess } from '$lib/nav';
	import Menu from '@lucide/svelte/icons/menu';
	import Search from '@lucide/svelte/icons/search';
	import AccountMenu from './account-menu.svelte';
	import CommandPalette from './command-palette.svelte';
	import GatewayNotice from './gateway-notice.svelte';
	import NavList from './nav-list.svelte';
	import PaletteButton from './palette-button.svelte';

	let {
		user,
		permissions,
		showTeams,
		organizationName,
		gateway,
		pathname,
		children
	}: NavAccess & {
		user: { name: string; email: string };
		organizationName: string;
		gateway: 'ok' | 'unavailable';
		pathname: string;
		children: Snippet;
	} = $props();

	let paletteOpen = $state(false);
	let menuOpen = $state(false);
	const sections = $derived(visibleSections({ permissions, showTeams }));
</script>

{#snippet foot()}
	<div class="mt-auto flex flex-col gap-1 px-3 pt-6 pb-3">
		<p class="px-2.5 text-muted-foreground">
			<StatusMark
				status={gateway === 'ok' ? 'normal' : 'alarm'}
				label={gateway === 'ok' ? 'Gateway running' : 'Gateway unreachable'}
			/>
		</p>
		<AccountMenu {user} />
	</div>
{/snippet}

<a
	href="#main"
	class="fixed top-2 left-2 z-50 -translate-y-16 rounded-lg bg-primary px-4 py-2 text-primary-foreground focus:translate-y-0"
>
	Skip to content
</a>

<CommandPalette bind:open={paletteOpen} {sections} />

<div class="lg:grid lg:min-h-dvh lg:grid-cols-[14.5rem_minmax(0,1fr)] lg:bg-sidebar">
	<header
		class="sticky top-0 z-30 flex h-14 items-center gap-1 border-b bg-sidebar pr-2 pl-4 lg:hidden"
	>
		<a href={resolve('/app')} class="mr-auto inline-flex min-h-11 items-center"><Wordmark /></a>
		<Button
			variant="ghost"
			size="icon"
			aria-label="Go to page"
			onclick={() => (paletteOpen = true)}
		>
			<Search />
		</Button>
		<Sheet.Root bind:open={menuOpen}>
			<Sheet.Trigger>
				{#snippet child({ props })}
					<Button {...props} variant="ghost" size="icon" aria-label="Menu"><Menu /></Button>
				{/snippet}
			</Sheet.Trigger>
			<Sheet.Content side="left" class="overflow-y-auto bg-sidebar">
				<Sheet.Header class="px-5.5 pt-5 pb-4">
					<Sheet.Title class="text-sm font-medium">{organizationName}</Sheet.Title>
					<Sheet.Description class="sr-only">Pages and account</Sheet.Description>
				</Sheet.Header>
				<NavList {sections} {pathname} onNavigate={() => (menuOpen = false)} />
				{@render foot()}
			</Sheet.Content>
		</Sheet.Root>
	</header>

	<div class="hidden bg-sidebar lg:block">
		<div class="sticky top-0 flex h-dvh flex-col overflow-y-auto">
			<div class="px-5.5 pt-5 pb-4">
				<a href={resolve('/app')} class="inline-flex min-h-6 items-center rounded-sm"
					><Wordmark /></a
				>
				<!-- Unnamed installations are called "uprox", which the logo already says. -->
				{#if organizationName.toLowerCase() !== 'uprox'}
					<p class="mt-1.5 truncate text-muted-foreground" title={organizationName}>
						{organizationName}
					</p>
				{/if}
			</div>
			<div class="px-3 pb-5"><PaletteButton onclick={() => (paletteOpen = true)} /></div>
			<NavList {sections} {pathname} />
			{@render foot()}
		</div>
	</div>

	<main
		id="main"
		tabindex="-1"
		class="min-w-0 bg-background px-4 pt-6 pb-16 outline-none sm:px-6 lg:my-2 lg:mr-2 lg:rounded-xl lg:px-10 lg:pt-8 lg:shadow-xs lg:ring-1 lg:ring-foreground/8"
	>
		{#if gateway === 'unavailable'}
			<div class="mb-8"><GatewayNotice /></div>
		{/if}
		{@render children()}
	</main>
</div>
