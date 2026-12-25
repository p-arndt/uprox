<script lang="ts">
	import { untrack } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { SettingsSwitches } from '#lib/server/settings.ts';
	import SettingsForm from './settings-form.svelte';
	import SwitchRow from './switch-row.svelte';

	let {
		settings,
		ssoName
	}: {
		settings: Pick<SettingsSwitches, 'tokensRecopyableDefault' | 'ssoSignupEnabled'>;
		/** null without single sign-on */
		ssoName: string | null;
	} = $props();

	const initial = untrack(() => settings);
	let recopyable = $state(initial.tokensRecopyableDefault);
	let ssoSignup = $state(initial.ssoSignupEnabled);
</script>

<SettingsForm action="?/security" values={{ recopyable, ssoSignup }}>
	<SwitchRow
		name="tokensRecopyableDefault"
		label={m.settings_recopy_label()}
		hint={m.settings_recopy_hint()}
		bind:checked={recopyable}
	/>
	{#if ssoName}
		<!-- An unchecked switch posts nothing; this tells it apart from a form without it. -->
		<input type="hidden" name="hasSsoSignup" value="true" />
		<SwitchRow
			name="ssoSignupEnabled"
			label={m.settings_sso_label({ name: ssoName ?? '' })}
			hint={m.settings_sso_hint()}
			bind:checked={ssoSignup}
		/>
	{/if}
</SettingsForm>
