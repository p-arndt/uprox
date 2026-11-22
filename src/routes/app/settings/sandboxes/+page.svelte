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
		<div class="space-y-2">
			<SwitchField
				name="sandboxEnabled"
				label="Members may use their sandbox"
				bind:checked={draft.values.sandboxEnabled}
			/>
		</div>

		<div class="grid max-w-md grid-cols-2 gap-3">
			<div class="space-y-2">
				<Label for="sandboxMonthlyBudgetUsd">Monthly budget per sandbox (USD)</Label>
				<Input
					id="sandboxMonthlyBudgetUsd"
					name="sandboxMonthlyBudgetUsd"
					type="number"
					min="0"
					step="0.01"
					bind:value={draft.values.sandboxMonthlyBudgetUsd}
				/>
			</div>
			<div class="space-y-2">
				<Label for="sandboxTokenTtlDays">Token lifetime (days)</Label>
				<Input
					id="sandboxTokenTtlDays"
					name="sandboxTokenTtlDays"
					type="number"
					min="1"
					max="365"
					step="1"
					bind:value={draft.values.sandboxTokenTtlDays}
				/>
			</div>
		</div>
		<p class="text-xs text-muted-foreground">
			Each sandbox is created on first use and keeps its own budget; you can tune one sandbox later
			from its project page. New sandbox tokens expire after the lifetime above, and users may only
			pick an earlier expiry. Turning sandboxes off keeps them, but their tokens stop working until
			it is on again.
		</p>
	</SettingsSection>
</div>
