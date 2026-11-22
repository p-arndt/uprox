<script lang="ts">
	import { can } from '#lib/permissions.ts';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import SettingsSection from '../settings-section.svelte';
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
		<div class="space-y-2">
			<Label for="cacheTtlSeconds">Default cache TTL (seconds)</Label>
			<Input
				id="cacheTtlSeconds"
				name="cacheTtlSeconds"
				type="number"
				min="0"
				class="max-w-xs"
				bind:value={draft.values.cacheTtlSeconds}
			/>
			<p class="text-xs text-muted-foreground">
				0 disables caching org-wide. Identical requests within the TTL replay the stored response at
				zero cost (streaming included). A project or token can override this.
			</p>
		</div>
	</SettingsSection>
</div>
