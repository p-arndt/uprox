<script lang="ts">
	import { untrack } from 'svelte';
	import LimitRow from '#lib/features/limits/limit-row.svelte';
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
			requestLogRetentionDays:
				value === '' || whole ? undefined : 'Enter a whole number from 1 to 3650.'
		};
	};
</script>

<SettingsForm action="?/requestLog" values={{ days }} {validate}>
	{#snippet children(errors)}
		<LimitRow
			id="{id}-days"
			title="Delete requests after"
			rule="Empty keeps them forever. Deleted requests also disappear from Usage, with their costs. Budgets are not affected."
			single
		>
			<NumberField
				id="{id}-days"
				name="requestLogRetentionDays"
				label="Delete requests after"
				bind:value={days}
				suffix="days"
				error={errors.requestLogRetentionDays}
				describedby="{id}-days-rule"
			/>
		</LimitRow>
	{/snippet}
</SettingsForm>
