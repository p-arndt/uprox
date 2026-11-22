<script lang="ts">
	import { can } from '#lib/permissions.ts';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import SwitchField from '#lib/components/form/switch-field.svelte';
	import SettingsSection from '../settings-section.svelte';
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
		<div class="space-y-3">
			<h3 class="text-sm font-medium">Instance ceiling</h3>
			<div class="grid max-w-md grid-cols-2 gap-3">
				<div class="space-y-2">
					<Label for="dailyBudgetUsd">Daily ceiling (USD)</Label>
					<Input
						id="dailyBudgetUsd"
						name="dailyBudgetUsd"
						type="number"
						min="0"
						step="0.01"
						placeholder="unlimited"
						bind:value={draft.values.dailyBudgetUsd}
					/>
				</div>
				<div class="space-y-2">
					<Label for="monthlyBudgetUsd">Monthly ceiling (USD)</Label>
					<Input
						id="monthlyBudgetUsd"
						name="monthlyBudgetUsd"
						type="number"
						min="0"
						step="0.01"
						placeholder="unlimited"
						bind:value={draft.values.monthlyBudgetUsd}
					/>
				</div>
			</div>
			<p class="text-xs text-muted-foreground">
				A spend ceiling across every project and token, enforced on top of per-project and per-token
				budgets. Summed from the audit log over UTC windows (daily resets at 00:00, monthly on the
				1st). Leave blank or 0 for unlimited. Once a window's total reaches the ceiling, further
				requests are denied with a 402 until the window resets.
			</p>
		</div>

		<div class="space-y-3">
			<h3 class="text-sm font-medium">Alerts</h3>
			<SwitchField
				name="budgetAlertsEnabled"
				label="Enable budget alerts"
				bind:checked={draft.values.budgetAlertsEnabled}
			/>
			<p class="text-xs text-muted-foreground">
				Email owners &amp; admins when a project nears or exceeds its budget.
			</p>

			<div class="space-y-2" class:opacity-50={!draft.values.budgetAlertsEnabled}>
				<Label for="budgetAlertThresholdPct">Warn threshold (% of budget)</Label>
				<Input
					id="budgetAlertThresholdPct"
					name="budgetAlertThresholdPct"
					type="number"
					min="1"
					max="100"
					class="max-w-xs"
					disabled={!draft.values.budgetAlertsEnabled}
					bind:value={draft.values.budgetAlertThresholdPct}
				/>
				<p class="text-xs text-muted-foreground">
					A project is flagged once its daily or monthly spend reaches this share of the ceiling,
					and again when it goes over. Each level emails once per window.
				</p>
			</div>

			<div class="space-y-2" class:opacity-50={!draft.values.budgetAlertsEnabled}>
				<Label for="budgetAlertEmail">Notification email (optional)</Label>
				<Input
					id="budgetAlertEmail"
					name="budgetAlertEmail"
					type="email"
					placeholder="team@example.com"
					class="max-w-xs"
					disabled={!draft.values.budgetAlertsEnabled}
					bind:value={draft.values.budgetAlertEmail}
				/>
				<p class="text-xs text-muted-foreground">
					Sent in addition to owners &amp; admins. Requires SMTP to be configured; otherwise the
					in-app banner is the only signal.
				</p>
			</div>
		</div>
	</SettingsSection>
</div>
