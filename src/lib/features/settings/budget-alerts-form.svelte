<script lang="ts">
	import { untrack } from 'svelte';
	import FormField from '$lib/components/form/form-field.svelte';
	import { Input } from '$lib/components/ui/input/index.js';
	import type { SettingsSwitches } from '$lib/server/settings';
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
			<div>
				<div class="flex flex-wrap items-center gap-x-2 gap-y-1">
					<label for="{id}-pct">First email at</label>
					<Input
						id="{id}-pct"
						name="budgetAlertThresholdPct"
						bind:value={threshold}
						inputmode="numeric"
						autocomplete="off"
						class="w-16 text-right tabular-nums"
						aria-invalid={errors.budgetAlertThresholdPct ? true : undefined}
						aria-describedby="{id}-pct-help"
					/>
					<span>% of a budget</span>
				</div>
				<p
					id="{id}-pct-help"
					class="mt-1.5 {errors.budgetAlertThresholdPct ? 'text-alarm' : 'text-muted-foreground'}"
				>
					{errors.budgetAlertThresholdPct ?? 'A second email follows when it is used up.'}
				</p>
			</div>
			<FormField
				label="Also send to"
				optional
				hint="Owners and admins always get it."
				error={errors.budgetAlertEmail}
				class="max-w-sm"
			>
				{#snippet children(control)}
					<Input
						{...control}
						type="email"
						name="budgetAlertEmail"
						bind:value={email}
						autocomplete="off"
						placeholder="finance@example.com"
					/>
				{/snippet}
			</FormField>
		{/if}
	{/snippet}
</SettingsForm>
