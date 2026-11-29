<script lang="ts">
	import { can } from '#lib/permissions.ts';
	import { Input } from '#lib/components/ui/input/index.js';
	import SettingsSection from '../settings-section.svelte';
	import SettingsGroup from '../settings-group.svelte';
	import SettingsRow from '../settings-row.svelte';
	import SettingsSwitchRow from '../settings-switch-row.svelte';
	import SectionTitle from '../section-title.svelte';
	import { settingsDraft } from '../settings-draft.svelte.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const canManage = $derived(can(data.actor, 'settings:manage'));

	// Inputs hold strings, so an unchanged "80" or an empty ceiling never reads as edited.
	const draft = settingsDraft(() => ({
		dailyBudgetUsd: String(data.settings.dailyBudgetUsd ?? ''),
		monthlyBudgetUsd: String(data.settings.monthlyBudgetUsd ?? ''),
		budgetAlertsEnabled: data.settings.budgetAlertsEnabled,
		budgetAlertThresholdPct: String(data.settings.budgetAlertThresholdPct),
		budgetAlertEmail: data.settings.budgetAlertEmail ?? ''
	}));
</script>

<div class="space-y-8">
	<SectionTitle
		title="Budgets and alerts"
		description="Ceilings across the whole instance, and who hears about them."
	/>

	<SettingsSection {draft} readonly={!canManage}>
		<SettingsGroup
			title="Instance ceiling"
			footer="A spend ceiling across every project and token, enforced on top of per-project and per-token budgets. Summed from the audit log over UTC windows (daily resets at 00:00, monthly on the 1st). Leave blank or 0 for unlimited. Once a window's total reaches the ceiling, further requests are denied with a 402 until the window resets."
		>
			<SettingsRow label="Daily ceiling (USD)" for="dailyBudgetUsd">
				<Input
					id="dailyBudgetUsd"
					name="dailyBudgetUsd"
					type="number"
					min="0"
					step="0.01"
					placeholder="unlimited"
					class="w-full text-right sm:w-36"
					bind:value={draft.values.dailyBudgetUsd}
				/>
			</SettingsRow>
			<SettingsRow label="Monthly ceiling (USD)" for="monthlyBudgetUsd">
				<Input
					id="monthlyBudgetUsd"
					name="monthlyBudgetUsd"
					type="number"
					min="0"
					step="0.01"
					placeholder="unlimited"
					class="w-full text-right sm:w-36"
					bind:value={draft.values.monthlyBudgetUsd}
				/>
			</SettingsRow>
		</SettingsGroup>

		<SettingsGroup title="Alerts">
			<SettingsSwitchRow
				name="budgetAlertsEnabled"
				label="Enable budget alerts"
				description="Email owners & admins when a project nears or exceeds its budget."
				bind:checked={draft.values.budgetAlertsEnabled}
			/>
			<SettingsRow
				label="Warn threshold (% of budget)"
				description="Flags a project once its spend reaches this share of a ceiling."
				for="budgetAlertThresholdPct"
				dimmed={!draft.values.budgetAlertsEnabled}
			>
				<Input
					id="budgetAlertThresholdPct"
					name="budgetAlertThresholdPct"
					type="number"
					min="1"
					max="100"
					class="w-full text-right sm:w-36"
					disabled={!draft.values.budgetAlertsEnabled}
					bind:value={draft.values.budgetAlertThresholdPct}
				/>
			</SettingsRow>
			<SettingsRow
				label="Notification email (optional)"
				description="Sent in addition to owners & admins."
				for="budgetAlertEmail"
				stacked
				dimmed={!draft.values.budgetAlertsEnabled}
			>
				<Input
					id="budgetAlertEmail"
					name="budgetAlertEmail"
					type="email"
					placeholder="team@example.com"
					disabled={!draft.values.budgetAlertsEnabled}
					bind:value={draft.values.budgetAlertEmail}
				/>
			</SettingsRow>
			{#snippet footer()}
				<div class="space-y-2">
					<p>
						A project is flagged once its daily or monthly spend reaches this share of the ceiling,
						and again when it goes over. Each level emails once per window.
					</p>
					<p>Requires SMTP to be configured; otherwise the in-app banner is the only signal.</p>
				</div>
			{/snippet}
		</SettingsGroup>
	</SettingsSection>
</div>
