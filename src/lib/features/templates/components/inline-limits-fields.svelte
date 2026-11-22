<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import { Checkbox as CheckboxPrimitive } from 'bits-ui';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Separator } from '#lib/components/ui/separator/index.js';
	import DisclosureSection from '#lib/components/form/disclosure-section.svelte';
	import FieldLabel from '#lib/components/form/field-label.svelte';
	import SelectField from '#lib/components/form/select-field.svelte';
	import ModelPatternInput from '#lib/features/templates/components/model-pattern-input.svelte';
	import ApplyTemplateSelect from '#lib/features/templates/components/apply-template-select.svelte';
	import {
		inlineLimitsFromRow,
		type InlineLimitRow,
		type InlineLimitValues
	} from '#lib/features/templates/inline-limits.ts';
	import type { InheritedLimits } from '#lib/features/templates/effective-config-view.ts';
	import {
		inheritedText,
		inlineLimitHelp,
		inlineLimitHints,
		preferredBackendRelevant,
		type InlineLimitScope
	} from '#lib/features/templates/inline-limits-hints.ts';

	let {
		providers,
		values,
		idPrefix,
		scope,
		inherited,
		templates = [],
		modelSuggestions = [],
		limitsExtra,
		accessExtra,
		advanced,
		extraLimitsActive = false,
		extraAccessActive = false,
		extraAdvancedActive = false
	}: {
		providers: { id: string; label: string }[];
		values: InlineLimitValues;
		/** prefixes field ids so multiple forms don't collide in the DOM */
		idPrefix: string;
		/**
		 * 'template' holds concrete values (no inherit); the other scopes inherit
		 * blank fields and only narrow or override what they inherit.
		 */
		scope: InlineLimitScope;
		/**
		 * What each field falls back to when left blank (token/project only), e.g.
		 * toInheritedLimits(explainInherited(...)). Omitted = a bare "inherit".
		 */
		inherited?: InheritedLimits;
		/**
		 * Saved templates to copy from. Applying one replaces every field below with
		 * the template's values; nothing stays linked. Omitted = no menu.
		 */
		templates?: (InlineLimitRow & { id: string; name: string })[];
		/**
		 * Known model ids (e.g. knownModelIds() from $lib/server/templates), offered
		 * while typing a model pattern and used to flag likely typos. Optional.
		 */
		modelSuggestions?: string[];
		/** parent-supplied fields rendered at the top of the Limits section */
		limitsExtra?: Snippet;
		/** parent-supplied fields rendered at the top of the Access section */
		accessExtra?: Snippet;
		/** parent-supplied fields rendered at the top of the Advanced section */
		advanced?: Snippet;
		/** a parent extra in that section carries a value, so it counts as active */
		extraLimitsActive?: boolean;
		extraAccessActive?: boolean;
		extraAdvancedActive?: boolean;
	} = $props();

	const id = (field: string) => `${idPrefix}-${field}`;
	const isTemplate = untrack(() => scope === 'template');
	// The fields hold their own copy: the parent's seed is read once, and applying a
	// template edits this copy only. Submitting posts the DOM inputs as before.
	const limits = $state<InlineLimitValues>(
		untrack(() => ({ ...values, allowedProviders: [...values.allowedProviders] }))
	);
	function applyTemplate(templateId: string) {
		const template = templates.find((t) => t.id === templateId);
		if (!template) return;
		Object.assign(limits, inlineLimitsFromRow(template));
		// the copied values sit in collapsed sections otherwise, so show them
		Object.assign(sectionOpen, { limits: true, access: true, advanced: true });
	}
	// Token/project fields fall through ("inherit") when blank. A template is the
	// base layer: its blank rate/budgets are stored as 0 (unlimited) while a
	// blank cache TTL keeps the instance default, so the placeholders say so.
	const providerLabel = (pid: string) => providers.find((p) => p.id === pid)?.label ?? pid;
	const blank = $derived(isTemplate ? undefined : inheritedText(inherited, providerLabel));
	const placeholders = $derived({
		rate: blank?.rate ?? '0 = unlimited',
		daily: blank?.daily ?? '0 = unlimited',
		monthly: blank?.monthly ?? '0 = unlimited',
		cache: blank?.cache ?? 'instance default'
	});
	// Details stay in hover hints to keep the form scannable; the semantics
	// people get wrong (per-token rate vs shared budget, 0 = unlimited, lists
	// narrow) are visible text.
	const help = $derived(inlineLimitHints(scope));
	const visibleHelp = $derived(inlineLimitHelp(scope));

	// Sections holding custom values start expanded; the rest collapse to keep
	// the form short. A template IS its limits, so it gets plain headings instead.
	const limitsActive = untrack(
		() =>
			extraLimitsActive ||
			values.rateLimitPerMinute !== '' ||
			values.dailyBudgetUsd !== '' ||
			values.monthlyBudgetUsd !== ''
	);
	const accessActive = untrack(
		() =>
			extraAccessActive ||
			values.allowedProviders.length > 0 ||
			values.allowedModels !== '' ||
			values.preferredProvider !== ''
	);
	const advancedActive = untrack(() => extraAdvancedActive || values.cacheTtlSeconds !== '');
	const sectionOpen = $state({
		limits: limitsActive,
		access: accessActive,
		advanced: advancedActive
	});

	// Reads the live selection so the preferred-backend field reacts to the providers checked.
	const backendRelevant = $derived(
		preferredBackendRelevant(limits.allowedProviders, inherited?.allowedProviders)
	);

	// OpenAI and Azure share the "gpt-*"/o-series namespace; pick which serves it.
	const preferredOptions = $derived([
		{ value: '', label: blank?.preferred ?? 'No preference' },
		...providers
			.filter((p) => p.id === 'openai' || p.id === 'azure')
			.map((p) => ({ value: p.id, label: p.label }))
	]);
</script>

{#snippet section(
	key: 'limits' | 'access' | 'advanced',
	title: string,
	summary: string | undefined,
	active: boolean,
	body: Snippet
)}
	{#if isTemplate}
		<section class="space-y-4">
			<h3 class="text-sm font-medium">{title}</h3>
			{@render body()}
		</section>
	{:else}
		<DisclosureSection
			{title}
			summary={active ? 'Custom' : summary}
			{active}
			bind:open={sectionOpen[key]}
		>
			{@render body()}
		</DisclosureSection>
	{/if}
{/snippet}

{#snippet limitsBody()}
	{@render limitsExtra?.()}
	<div class="space-y-2">
		<FieldLabel for={id('rateLimitPerMinute')} label="Rate limit (req/min)" hint={help.rate} />
		<Input
			id={id('rateLimitPerMinute')}
			name="rateLimitPerMinute"
			type="number"
			min="0"
			step="1"
			placeholder={placeholders.rate}
			bind:value={limits.rateLimitPerMinute}
		/>
		<p class="text-xs text-muted-foreground">{visibleHelp.rate}</p>
	</div>
	<div class="space-y-2">
		<FieldLabel label="Budget (USD)" hint={help.budget} />
		<div class="grid grid-cols-2 gap-3">
			<div class="space-y-1">
				<Label for={id('dailyBudgetUsd')} class="text-xs font-normal text-muted-foreground">
					Daily
				</Label>
				<Input
					id={id('dailyBudgetUsd')}
					name="dailyBudgetUsd"
					type="number"
					min="0"
					step="0.01"
					placeholder={placeholders.daily}
					bind:value={limits.dailyBudgetUsd}
				/>
			</div>
			<div class="space-y-1">
				<Label for={id('monthlyBudgetUsd')} class="text-xs font-normal text-muted-foreground">
					Monthly
				</Label>
				<Input
					id={id('monthlyBudgetUsd')}
					name="monthlyBudgetUsd"
					type="number"
					min="0"
					step="0.01"
					placeholder={placeholders.monthly}
					bind:value={limits.monthlyBudgetUsd}
				/>
			</div>
		</div>
		<p class="text-xs text-muted-foreground">{visibleHelp.budget}</p>
	</div>
{/snippet}

{#snippet accessBody()}
	<p class="text-xs text-muted-foreground">{visibleHelp.cascade}</p>
	{@render accessExtra?.()}
	<div class="space-y-2">
		<FieldLabel label="Allowed providers" hint={help.providers} />
		<CheckboxPrimitive.Group
			name="allowedProviders"
			bind:value={limits.allowedProviders}
			class="flex flex-wrap gap-x-5 gap-y-2.5"
		>
			{#each providers as p (p.id)}
				<div class="flex items-center gap-2">
					<Checkbox id={id(`prov-${p.id}`)} value={p.id} />
					<Label for={id(`prov-${p.id}`)} class="font-normal">{p.label}</Label>
				</div>
			{/each}
		</CheckboxPrimitive.Group>
		<p class="text-xs text-muted-foreground">{visibleHelp.providers}</p>
		{#if blank?.providers}
			<p class="text-xs text-muted-foreground">{blank.providers}</p>
		{/if}
	</div>

	<div class="space-y-2">
		<FieldLabel for={id('allowedModels')} label="Allowed models" hint={help.models} />
		<ModelPatternInput
			id={id('allowedModels')}
			name="allowedModels"
			bind:value={limits.allowedModels}
			suggestions={modelSuggestions}
			placeholder={blank?.models ?? 'gpt-4o*, claude-sonnet-4-6'}
		/>
		<p class="text-xs text-muted-foreground">{visibleHelp.models}</p>
	</div>

	<div class="space-y-2">
		{#if backendRelevant}
			<FieldLabel
				for={id('preferredProvider')}
				label="Preferred OpenAI backend"
				hint={help.preferred}
			/>
			<SelectField
				id={id('preferredProvider')}
				name="preferredProvider"
				bind:value={limits.preferredProvider}
				options={preferredOptions}
			/>
		{:else}
			<!-- keep the stored choice; it takes effect again once both are allowed -->
			<input type="hidden" name="preferredProvider" value={limits.preferredProvider} />
			<p class="text-xs text-muted-foreground">
				Preferred OpenAI backend: not needed, it only matters when both OpenAI and Azure OpenAI are
				allowed.
			</p>
		{/if}
	</div>
{/snippet}

{#snippet advancedBody()}
	{@render advanced?.()}
	<div class="grid grid-cols-2 gap-3">
		<div class="space-y-2">
			<FieldLabel for={id('cacheTtlSeconds')} label="Cache TTL (s)" hint={help.cache} />
			<Input
				id={id('cacheTtlSeconds')}
				name="cacheTtlSeconds"
				type="number"
				min="0"
				step="1"
				placeholder={placeholders.cache}
				bind:value={limits.cacheTtlSeconds}
			/>
		</div>
	</div>
	<p class="text-xs text-muted-foreground">{visibleHelp.cache}</p>
{/snippet}

<div class="space-y-4">
	{#if !isTemplate && templates.length > 0}
		<div class="space-y-2">
			<FieldLabel
				for={id('applyTemplate')}
				label="Apply template"
				hint="Copies the template's values into every field below. Nothing stays linked to it afterwards."
			/>
			<ApplyTemplateSelect id={id('applyTemplate')} {templates} onApply={applyTemplate} />
		</div>
		<Separator />
	{/if}
	{@render section(
		'limits',
		'Limits',
		blank?.limitsSummary,
		!isTemplate && limitsActive,
		limitsBody
	)}
	<Separator />
	{@render section(
		'access',
		'Access',
		blank?.accessSummary,
		!isTemplate && accessActive,
		accessBody
	)}
	<Separator />
	{@render section(
		'advanced',
		isTemplate ? 'Cache' : 'Advanced',
		blank?.advancedSummary,
		!isTemplate && advancedActive,
		advancedBody
	)}
</div>
