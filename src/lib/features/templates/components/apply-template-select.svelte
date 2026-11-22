<script lang="ts">
	import * as Select from '#lib/components/ui/select/index.js';

	// Picks a template to copy into a limits form. Nothing is posted: the choice
	// only fills the fields, and the picker resets so the same template can be
	// applied again after editing.

	let {
		id,
		templates,
		onApply
	}: {
		id: string;
		templates: { id: string; name: string }[];
		onApply: (templateId: string) => void;
	} = $props();

	let picked = $state('');

	$effect(() => {
		if (!picked) return;
		const chosen = picked;
		picked = '';
		onApply(chosen);
	});
</script>

<Select.Root type="single" bind:value={picked}>
	<Select.Trigger {id} class="w-full">Apply a template…</Select.Trigger>
	<Select.Content>
		{#each templates as t (t.id)}
			<Select.Item value={t.id} label={t.name}>{t.name}</Select.Item>
		{/each}
	</Select.Content>
</Select.Root>
