<script lang="ts">
	import { untrack } from 'svelte';
	import LimitRow from '#lib/features/limits/limit-row.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import NumberField from '#lib/features/limits/number-field.svelte';
	import type { SettingsSwitches } from '#lib/server/settings.ts';
	import SettingsForm from './settings-form.svelte';

	let {
		settings
	}: {
		settings: Pick<SettingsSwitches, 'requestLogRetentionDays'>;
	} = $props();

	const initial = untrack(() => settings);
	let days = $state(
		initial.requestLogRetentionDays === null ? '' : String(initial.requestLogRetentionDays)
	);
	const id = $props.id();

	const validate = () => {
		const value = days.trim();
		const whole = /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 3650;
		return {
			requestLogRetentionDays: value === '' || whole ? undefined : m.settings_retention_invalid()
		};
	};
</script>

<SettingsForm action="?/requestLog" values={{ days }} {validate}>
	{#snippet children(errors)}
		<LimitRow
			id="{id}-days"
			title={m.settings_retention_title()}
			rule={m.settings_retention_rule()}
			single
		>
			<NumberField
				id="{id}-days"
				name="requestLogRetentionDays"
				clearLabel={m.settings_clear_retention()}
				bind:value={days}
				suffix={m.settings_unit_days()}
				error={errors.requestLogRetentionDays}
				describedby="{id}-days-rule"
			/>
		</LimitRow>
	{/snippet}
</SettingsForm>
