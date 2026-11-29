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

	const draft = settingsDraft(() => ({
		sandboxEnabled: data.settings.sandboxEnabled,
		sandboxMonthlyBudgetUsd: String(data.settings.sandboxMonthlyBudgetUsd),
		sandboxTokenTtlDays: String(data.settings.sandboxTokenTtlDays)
	}));
</script>

<div class="space-y-8">
	<SectionTitle
		title="Sandboxes"
		description="A personal project for each member, for test tokens."
	/>

	<SettingsSection {draft} readonly={!canManage}>
		<SettingsGroup
			footer="Turning sandboxes off keeps them, but their tokens stop working until it is on again."
		>
			<SettingsSwitchRow
				name="sandboxEnabled"
				label="Members may use their sandbox"
				bind:checked={draft.values.sandboxEnabled}
			/>
		</SettingsGroup>

		<SettingsGroup
			title="Limits"
			footer="Each sandbox is created on first use and keeps its own budget; you can tune one sandbox later from its project page. New sandbox tokens expire after the lifetime above, and users may only pick an earlier expiry."
		>
			<SettingsRow label="Monthly budget per sandbox (USD)" for="sandboxMonthlyBudgetUsd">
				<Input
					id="sandboxMonthlyBudgetUsd"
					name="sandboxMonthlyBudgetUsd"
					type="number"
					min="0"
					step="0.01"
					class="w-full text-right sm:w-36"
					bind:value={draft.values.sandboxMonthlyBudgetUsd}
				/>
			</SettingsRow>
			<SettingsRow label="Token lifetime (days)" for="sandboxTokenTtlDays">
				<Input
					id="sandboxTokenTtlDays"
					name="sandboxTokenTtlDays"
					type="number"
					min="1"
					max="365"
					step="1"
					class="w-full text-right sm:w-36"
					bind:value={draft.values.sandboxTokenTtlDays}
				/>
			</SettingsRow>
		</SettingsGroup>
	</SettingsSection>
</div>
