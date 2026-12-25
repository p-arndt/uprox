<script lang="ts">
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { LANGUAGES } from '#lib/i18n.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale, isLocale, locales, setLocale } from '#lib/paraglide/runtime.js';
</script>

<!-- Choosing a language reloads the page, because the server renders in it as well. -->
<DropdownMenu.RadioGroup
	aria-label={m.language_label()}
	value={getLocale()}
	onValueChange={(value) => {
		if (isLocale(value)) setLocale(value);
	}}
>
	{#each locales as locale (locale)}
		<DropdownMenu.RadioItem value={locale} lang={locale}>
			{LANGUAGES[locale]}
		</DropdownMenu.RadioItem>
	{/each}
</DropdownMenu.RadioGroup>
