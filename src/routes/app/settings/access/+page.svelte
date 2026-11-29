<script lang="ts">
	import { can } from '#lib/permissions.ts';
	import SettingsSection from '../settings-section.svelte';
	import SettingsGroup from '../settings-group.svelte';
	import SettingsSwitchRow from '../settings-switch-row.svelte';
	import SectionTitle from '../section-title.svelte';
	import { settingsDraft } from '../settings-draft.svelte.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const canManage = $derived(can(data.actor, 'settings:manage'));

	const draft = settingsDraft(() => ({
		tokensRecopyableDefault: data.settings.tokensRecopyableDefault,
		ssoSignupEnabled: data.settings.ssoSignupEnabled
	}));
</script>

<div class="space-y-8">
	<SectionTitle
		title="Access and security"
		description="How people and machine tokens get in, and how tokens are stored."
	/>

	<SettingsSection {draft} readonly={!canManage}>
		{#if data.oidcEnabled}
			<SettingsGroup title="Sign-in">
				<SettingsSwitchRow
					name="ssoSignupEnabled"
					label="Allow new members to sign up via SSO"
					description="Anyone who can sign in with your identity provider gets an account."
					bind:checked={draft.values.ssoSignupEnabled}
				/>
				{#snippet footer()}
					<p>
						When on, anyone who can sign in with your identity provider gets an account on first
						sign-in. Off limits SSO to existing members and invited addresses; everyone else is
						turned away until an admin invites them. Existing members are unaffected.
					</p>
				{/snippet}
			</SettingsGroup>
		{/if}

		<SettingsGroup title="Machine tokens">
			<SettingsSwitchRow
				name="tokensRecopyableDefault"
				label="Allow re-copying new tokens by default"
				description="Pre-checks the re-copy box when issuing a token."
				bind:checked={draft.values.tokensRecopyableDefault}
			/>
			{#snippet footer()}
				<div class="space-y-2">
					<p>
						When on, the "Allow re-copying later" box is pre-checked when issuing a token, storing
						its secret encrypted so it can be revealed and copied again. The issuer can still
						override it per token. Off keeps tokens hash-only by default: shown once, then
						unrecoverable, which is more secure (a database leak can't expose them). Existing tokens
						are unaffected.
					</p>
					<p>Member permissions are set per team. Open a team to change what its members may do.</p>
				</div>
			{/snippet}
		</SettingsGroup>
	</SettingsSection>
</div>
