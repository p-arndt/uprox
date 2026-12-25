<script lang="ts">
	import Section from '#lib/components/layout/section.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import LimitsEditor from '#lib/features/limits/limits-editor.svelte';
	import BudgetAlertsForm from '#lib/features/settings/budget-alerts-form.svelte';
	import RequestLogForm from '#lib/features/settings/request-log-form.svelte';
	import SecurityForm from '#lib/features/settings/security-form.svelte';

	let { data } = $props();
</script>

<svelte:head><title>{m.nav_settings()} · uprox</title></svelte:head>

<!-- the first section sits right under the navigation's own rule -->
<div class="flex flex-col gap-12 [&>section:first-child]:border-t-0 [&>section:first-child]:pt-0">
	{#if data.organization}
		<Section
			title={m.settings_section_organization_limits()}
			description={m.settings_section_organization_limits_description()}
			split
		>
			<LimitsEditor
				level="organization"
				limits={data.organization.limits}
				parents={[]}
				{...data.organization.editor}
			/>
		</Section>
	{/if}
	{#if data.switches}
		<Section title={m.settings_section_budget_alerts()} split>
			<BudgetAlertsForm settings={data.switches} mailConfigured={data.mailConfigured} />
		</Section>
		<Section title={m.settings_section_request_log()} split>
			<RequestLogForm settings={data.switches} />
		</Section>
		<Section title={m.settings_section_security()} split>
			<SecurityForm settings={data.switches} ssoName={data.ssoName} />
		</Section>
	{/if}
</div>
