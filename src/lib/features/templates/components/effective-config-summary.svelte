<script lang="ts">
	import {
		effectiveConfigRows,
		type ExplainedConfig
	} from '#lib/features/templates/effective-config-view.ts';

	// The resolved limits and access for a token (full cascade) or a project
	// (project → team → instance), each with the layer it came from.

	let {
		config,
		subject,
		projectName,
		providerLabels = {},
		class: className = ''
	}: {
		/** from explainEffectiveConfig (server) */
		config: ExplainedConfig;
		/** whose settings these are; a project view explains the per-token rate */
		subject: 'token' | 'project';
		/** names the project in the shared-budget line */
		projectName?: string;
		/** provider id → display label */
		providerLabels?: Record<string, string>;
		class?: string;
	} = $props();

	const rows = $derived(effectiveConfigRows(config, { subject, projectName, providerLabels }));
</script>

<dl class="divide-y text-sm {className}">
	{#each rows as row (row.key)}
		<div class="grid gap-1 py-2.5 first:pt-0 last:pb-0 sm:grid-cols-[11rem_1fr] sm:gap-4">
			<dt class="text-muted-foreground">{row.key}</dt>
			<dd class="min-w-0">
				<div class="font-medium break-words">{row.value}</div>
				<div class="text-xs text-muted-foreground">{row.source}</div>
			</dd>
		</div>
	{/each}
</dl>
