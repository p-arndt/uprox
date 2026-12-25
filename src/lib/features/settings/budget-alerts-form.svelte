<script lang="ts">
	import { untrack } from 'svelte';
	import { Input } from '#lib/components/ui/input/index.js';
	import LimitRow from '#lib/features/limits/limit-row.svelte';
	import { m } from '#lib/paraglide/messages.js';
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
			budgetAlertThresholdPct: !enabled || whole ? undefined : m.settings_threshold_invalid()
		};
	};
</script>

<SettingsForm action="?/alerts" values={{ enabled, threshold, email }} {validate}>
	{#snippet children(errors)}
		<SwitchRow
			name="budgetAlertsEnabled"
			label={m.settings_alerts_toggle()}
			hint={mailConfigured ? undefined : m.settings_alerts_no_mail()}
			bind:checked={enabled}
		/>
		{#if enabled}
			<LimitRow
				id="{id}-pct"
				title={m.settings_alerts_first_at()}
				rule={m.settings_alerts_first_rule()}
				single
			>
				<NumberField
					id="{id}-pct"
					name="budgetAlertThresholdPct"
					bind:value={threshold}
					suffix={m.settings_alerts_percent_of_budget()}
					clearable={false}
					error={errors.budgetAlertThresholdPct}
					describedby="{id}-pct-rule"
				/>
			</LimitRow>
			<LimitRow
				id="{id}-email"
				title={m.settings_alerts_also_send()}
				rule={m.settings_alerts_also_send_rule()}
				single
			>
				<Input
					id="{id}-email"
					type="email"
					name="budgetAlertEmail"
					bind:value={email}
					autocomplete="off"
					placeholder={m.settings_alerts_email_placeholder()}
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
