<script lang="ts">
	import { setMode, userPrefersMode } from 'mode-watcher';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import ChevronsUpDown from '@lucide/svelte/icons/chevrons-up-down';
	import LanguageItems from './language-items.svelte';

	let { user }: { user: { name: string; email: string } } = $props();

	const THEMES = [
		{ value: 'system', label: m.account_menu_theme_system() },
		{ value: 'light', label: m.account_menu_theme_light() },
		{ value: 'dark', label: m.account_menu_theme_dark() }
	] as const;

	let signOut: HTMLFormElement | undefined = $state();
</script>

<!-- Outside the menu, which unmounts as soon as an item is chosen. -->
<form method="post" action="/signout" class="hidden" bind:this={signOut}></form>

<DropdownMenu.Root>
	<DropdownMenu.Trigger
		class="flex min-h-11 w-full items-center gap-2 rounded-lg px-2.5 text-left hover:bg-foreground/5 aria-expanded:bg-foreground/5"
		aria-label={m.account_menu_label({ name: user.name })}
	>
		<span class="min-w-0 flex-1 truncate font-medium">{user.name}</span>
		<ChevronsUpDown class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
	</DropdownMenu.Trigger>
	<DropdownMenu.Content side="top" align="start" class="min-w-52">
		<p class="truncate px-3 py-2 text-muted-foreground">{user.email}</p>
		<DropdownMenu.Group>
			<DropdownMenu.Item onSelect={() => goto(resolve('/app/account'))}>
				{m.account_menu_account()}
			</DropdownMenu.Item>
		</DropdownMenu.Group>
		<DropdownMenu.Separator />
		<DropdownMenu.RadioGroup
			aria-label={m.account_menu_theme()}
			value={userPrefersMode.current}
			onValueChange={(value) => {
				const theme = THEMES.find((t) => t.value === value);
				if (theme) setMode(theme.value);
			}}
		>
			{#each THEMES as theme (theme.value)}
				<DropdownMenu.RadioItem value={theme.value}>{theme.label}</DropdownMenu.RadioItem>
			{/each}
		</DropdownMenu.RadioGroup>
		<DropdownMenu.Separator />
		<DropdownMenu.Sub>
			<DropdownMenu.SubTrigger>{m.language_label()}</DropdownMenu.SubTrigger>
			<DropdownMenu.SubContent><LanguageItems /></DropdownMenu.SubContent>
		</DropdownMenu.Sub>
		<DropdownMenu.Separator />
		<DropdownMenu.Item onSelect={() => signOut?.requestSubmit()}>
			{m.account_menu_sign_out()}
		</DropdownMenu.Item>
	</DropdownMenu.Content>
</DropdownMenu.Root>
