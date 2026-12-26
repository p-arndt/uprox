<script lang="ts">
	import { setMode, userPrefersMode } from 'mode-watcher';
	import { MediaQuery } from 'svelte/reactivity';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import PersonMark from '#lib/components/brand/person-mark.svelte';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { LANGUAGES } from '#lib/i18n.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import ChevronsUpDown from '@lucide/svelte/icons/chevrons-up-down';
	import CircleUser from '@lucide/svelte/icons/circle-user';
	import Languages from '@lucide/svelte/icons/languages';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Monitor from '@lucide/svelte/icons/monitor';
	import Moon from '@lucide/svelte/icons/moon';
	import Palette from '@lucide/svelte/icons/palette';
	import Sun from '@lucide/svelte/icons/sun';
	import LanguageItems from './language-items.svelte';

	let { user }: { user: { name: string; email: string } } = $props();

	const THEMES = [
		{ value: 'light', label: m.account_menu_theme_light(), icon: Sun },
		{ value: 'dark', label: m.account_menu_theme_dark(), icon: Moon },
		{ value: 'system', label: m.account_menu_theme_system(), icon: Monitor }
	] as const;

	// A phone has no room for the languages beside the menu, so they open on top of it.
	const narrow = new MediaQuery('width < 30rem');

	let signOut: HTMLFormElement | undefined = $state();
</script>

<!-- Outside the menu, which unmounts as soon as an item is chosen. -->
<form method="post" action="/signout" class="hidden" bind:this={signOut}></form>

<DropdownMenu.Root>
	<DropdownMenu.Trigger
		class="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2 text-left hover:bg-foreground/5 aria-expanded:bg-foreground/5"
		aria-label={m.account_menu_label({ name: user.name })}
	>
		<PersonMark name={user.name} class="size-7 text-xs" />
		<span class="min-w-0 flex-1 truncate font-medium">{user.name}</span>
		<ChevronsUpDown class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
	</DropdownMenu.Trigger>
	<DropdownMenu.Content side="top" align="start" class="w-68 max-w-[calc(100vw-1.5rem)]">
		<DropdownMenu.Item onSelect={() => goto(resolve('/app/account'))}>
			<CircleUser class="text-muted-foreground" />
			<span class="grid min-w-0 flex-1">
				{m.account_menu_account()}
				<span class="truncate text-xs font-normal text-muted-foreground" title={user.email}>
					{user.email}
				</span>
			</span>
		</DropdownMenu.Item>
		<DropdownMenu.Separator />
		<div class="flex items-center gap-2.5 py-1 pr-1.5 pl-3 font-medium">
			<Palette class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
			<span class="min-w-0 flex-1 truncate" aria-hidden="true">{m.account_menu_theme()}</span>
			<DropdownMenu.RadioGroup
				aria-label={m.account_menu_theme()}
				class="flex shrink-0 rounded-lg bg-foreground/5 p-0.5"
				value={userPrefersMode.current}
				onValueChange={(value) => {
					const theme = THEMES.find((t) => t.value === value);
					if (theme) setMode(theme.value);
				}}
			>
				{#each THEMES as theme (theme.value)}
					<!-- Stays open, so the themes can be compared. The filled item replaces the check. -->
					<DropdownMenu.RadioItem
						value={theme.value}
						closeOnSelect={false}
						aria-label={theme.label}
						title={theme.label}
						class="h-7 w-8 justify-center p-0 text-muted-foreground data-[state=checked]:bg-background data-[state=checked]:text-foreground data-[state=checked]:shadow-xs data-[state=checked]:ring-1 data-[state=checked]:ring-foreground/10 dark:data-[state=checked]:bg-foreground/15 pointer-coarse:w-11 [&>[data-slot=dropdown-menu-radio-item-indicator]]:hidden"
					>
						<theme.icon />
					</DropdownMenu.RadioItem>
				{/each}
			</DropdownMenu.RadioGroup>
		</div>
		<DropdownMenu.Sub>
			<DropdownMenu.SubTrigger class="gap-2.5 [&>svg:last-child]:text-muted-foreground">
				<Languages class="text-muted-foreground" />
				<span class="min-w-0 flex-1 truncate">{m.language_label()}</span>
				<span class="font-normal text-muted-foreground">{LANGUAGES[getLocale()]}</span>
			</DropdownMenu.SubTrigger>
			<DropdownMenu.SubContent sideOffset={narrow.current ? -160 : 8}>
				<LanguageItems />
			</DropdownMenu.SubContent>
		</DropdownMenu.Sub>
		<DropdownMenu.Separator />
		<DropdownMenu.Item onSelect={() => signOut?.requestSubmit()}>
			<LogOut class="text-muted-foreground" />
			{m.account_menu_sign_out()}
		</DropdownMenu.Item>
	</DropdownMenu.Content>
</DropdownMenu.Root>
