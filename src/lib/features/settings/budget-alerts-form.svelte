<script lang="ts">
	import { untrack } from 'svelte';
	import { Input } from '#lib/components/ui/input/index.js';
	import LimitRow from '#lib/features/limits/limit-row.svelte';
	import NumberField from '#lib/features/limits/number-field.svelte';
	import type { SettingsSwitches } from '#lib/server/settings.ts';
	import SettingsForm from './settings-form.svelte';
	import SwitchRow from './switch-row.svelte';

	let {
		settings,
		mailConfigured
	}: {
		settings: Pick<
			SettingsSwitches,
			'budgetAlertsEnabled' | 'budgetAlertThresholdPct' | 'budgetAlertEmail'
		>;
		mailConfigured: boolean;
	} = $props();

	const initial = untrack(() => settings);
	let enabled = $state(initial.budgetAlertsEnabled);
	let threshold = $state(String(initial.budgetAlertThresholdPct));
	let email = $state(initial.budgetAlertEmail ?? '');
	const id = $props.id();

	const validate = () => {
		const pct = Number(threshold);
		const whole = /^\d+$/.test(threshold.trim()) && pct >= 1 && pct <= 100;
		return {
			budgetAlertThresholdPct: !enabled || whole ? undefined : 'Enter a whole number from 1 to 100.'
		};
	};
</script>

<SettingsForm action="?/alerts" values={{ enabled, threshold, email }} {validate}>
	{#snippet children(errors)}
		<SwitchRow
			name="budgetAlertsEnabled"
			label="Email when a budget runs low"
			hint={mailConfigured
				? undefined
				: 'No mail server is configured, so no email is sent. Set the SMTP variables in the environment.'}
			bind:checked={enabled}
		/>
		{#if enabled}
			<LimitRow
				id="{id}-pct"
				title="First email at"
				rule="A second email follows when the budget is used up."
				single
			>
				<NumberField
					id="{id}-pct"
					name="budgetAlertThresholdPct"
					label="First email at"
					bind:value={threshold}
					suffix="% of a budget"
					clearable={false}
					error={errors.budgetAlertThresholdPct}
					describedby="{id}-pct-rule"
				/>
			</LimitRow>
			<LimitRow
				id="{id}-email"
				title="Also send to"
				rule="Optional. Owners and admins always get it."
				single
			>
				<Input
					id="{id}-email"
					type="email"
					name="budgetAlertEmail"
					bind:value={email}
					autocomplete="off"
					placeholder="finance@example.com"
					class="max-w-sm"
					aria-invalid={errors.budgetAlertEmail ? true : undefined}
					aria-describedby="{errors.budgetAlertEmail ? `${id}-email-error ` : ''}{id}-email-rule"
				/>
				{#if errors.budgetAlertEmail}
					<p id="{id}-email-error" class="text-alarm">{errors.budgetAlertEmail}</p>
				{/if}
			</LimitRow>
		{/if}
	{/snippet}
</SettingsForm>
