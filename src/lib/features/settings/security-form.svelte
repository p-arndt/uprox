<script lang="ts">
	import { untrack } from 'svelte';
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
		label="New tokens can be shown again"
		hint="Stores an encrypted copy. Existing tokens don't change."
		bind:checked={recopyable}
	/>
	{#if ssoName}
		<!-- An unchecked switch posts nothing; this tells it apart from a form without it. -->
		<input type="hidden" name="hasSsoSignup" value="true" />
		<SwitchRow
			name="ssoSignupEnabled"
			label="Anyone who signs in with {ssoName} gets an account"
			hint="Off: only invited people. New accounts start without a role."
			bind:checked={ssoSignup}
		/>
	{/if}
</SettingsForm>
