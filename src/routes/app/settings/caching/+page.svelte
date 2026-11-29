<script lang="ts">
	import { can } from '#lib/permissions.ts';
	import { Input } from '#lib/components/ui/input/index.js';
	import SettingsSection from '../settings-section.svelte';
	import SettingsGroup from '../settings-group.svelte';
	import SettingsRow from '../settings-row.svelte';
	import SectionTitle from '../section-title.svelte';
	import { settingsDraft } from '../settings-draft.svelte.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const canManage = $derived(can(data.actor, 'settings:manage'));

	const draft = settingsDraft(() => ({
		cacheTtlSeconds: String(data.settings.cacheTtlSeconds)
	}));
</script>

<div class="space-y-8">
	<SectionTitle
		title="Caching"
		description="Exact-match response cache for chat and embeddings, applied to every project."
	/>

	<SettingsSection {draft} readonly={!canManage}>
		<SettingsGroup
			footer="Identical requests within the TTL replay the stored response at zero cost (streaming included). A project or token can override this."
		>
			<SettingsRow
				label="Default cache TTL (seconds)"
				description="0 disables caching org-wide."
				for="cacheTtlSeconds"
			>
				<Input
					id="cacheTtlSeconds"
					name="cacheTtlSeconds"
					type="number"
					min="0"
					class="w-full text-right sm:w-36"
					bind:value={draft.values.cacheTtlSeconds}
				/>
			</SettingsRow>
		</SettingsGroup>
	</SettingsSection>
</div>
