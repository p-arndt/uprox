<script lang="ts">
	import { onDestroy, tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { ActionResult } from '$app/forms';
	import UsageBar from '#lib/components/data/usage-bar.svelte';
	import FormError from '#lib/components/form/form-error.svelte';
	import SubmitButton from '#lib/components/form/submit-button.svelte';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { formatCount, formatUsd } from '#lib/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { can } from '#lib/permissions.ts';
	import type { LimitLevel } from '#lib/server/gateway-client.ts';
	import type { Limits } from '#lib/server/limits.ts';
	import ConnectionRules from './connection-rules.svelte';
	import {
		alreadySpent,
		cacheValue,
		draftChanged,
		draftErrors,
		draftOf,
		draftSummary,
		emptyLists,
		fieldChanged,
		LIMIT_FIELDS,
		NOTHING_SET,
		type LimitKey
	} from './limit-draft';
	import LimitRow from './limit-row.svelte';
	import { limitText, parentLines, type ParentLimits } from './limit-text';
	import ModelRules from './model-rules.svelte';
	import NumberField from './number-field.svelte';
	import RadioOptions from './radio-options.svelte';
	import UnsavedGuard from './unsaved-guard.svelte';

	// On a page this is a form of its own with a save bar. With `embedded` it only adds
	// its fields to the form around it, and stops that form from submitting bad values.
	let {
		level,
		limits,
		parents,
		connections,
		models,
		aliases = [],
		spent = null,
		unpriced = 0,
		readonly = false,
		embedded = false,
		name,
		action = '?/limits',
		error = null,
		summary = $bindable(),
		onInvalid,
		onSaved
	}: {
		level: LimitLevel;
		/** as stored on this level */
		limits: Limits;
		/** the levels above, highest first; empty for the organization */
		parents: ParentLimits[];
		connections: { id: string; label: string; slug: string }[];
		/** null while the gateway cannot list them */
		models: string[] | null;
		aliases?: string[];
		/** this day's and month's spend of the level; null when unknown */
		spent?: { daily: number; monthly: number } | null;
		/** requests of this month without a price */
		unpriced?: number;
		readonly?: boolean;
		embedded?: boolean;
		/** the object, for the question before everything is refused */
		name?: string;
		/** form action that reads `parseLimits` */
		action?: string;
		/** embedded only: what the surrounding form's action returned */
		error?: { field?: string; message?: string } | null;
		/** embedded only: the values in a few words, for a collapsed section */
		summary?: string;
		/** embedded only: open whatever hides the fields */
		onInvalid?: () => void;
		onSaved?: () => void;
	} = $props();

	const uid = $props.id();
	const idOf = (key: LimitKey) => `${uid}-${key}`;

	// Refreshing the page data creates equal limits as a new object. Going through the
	// text keeps what is being typed unless the stored values really changed.
	const stored = $derived(JSON.stringify(limits));
	let resets = $state(0);
	const draft = $derived.by(() => {
		void resets;
		const value = $state(draftOf(JSON.parse(stored)));
		return value;
	});
	const saved = $derived(draftOf(limits));
	const dirty = $derived(!readonly && draftChanged(draft, saved));

	let touched = $state<Partial<Record<LimitKey, boolean>>>({});
	let submitted = $state(false);
	let pending = $state(false);
	let justSaved = $state(false);
	let failure = $state<{ field?: string; message: string; draft: string } | null>(null);
	let confirming = $state(false);
	let confirmed = false;
	let cancel = $state<HTMLElement | null>(null);
	let form = $state<HTMLFormElement | null>(null);
	let reload: ReturnType<typeof setTimeout> | undefined;
	onDestroy(() => clearTimeout(reload));

	const invalid = $derived(draftErrors(draft));
	const rejected = $derived.by(() => {
		if (embedded) return error;
		// an answer about values that have been changed since says nothing any more
		return failure && failure.draft === JSON.stringify(draft) ? failure : null;
	});
	const isLimit = (field?: string) => LIMIT_FIELDS.some((f) => f.key === field);
	const formMessage = $derived(rejected && !isLimit(rejected.field) ? rejected.message : null);

	function errorOf(key: LimitKey): string | undefined {
		if ((submitted || touched[key] || key === 'allowedModels') && invalid[key]) return invalid[key];
		return rejected?.field === key ? rejected.message : undefined;
	}

	$effect(() => {
		if (embedded) summary = draftSummary(draft);
	});

	const showTeams = $derived(page.data.showTeams !== false);
	const maySetPrices = $derived(can(page.data.bindings ?? [], 'prices.write'));

	const rules: Record<LimitKey, string> = $derived({
		dailyBudgetUsd:
			level === 'organization' ? m.limits_rule_daily_organization() : m.limits_rule_daily(),
		monthlyBudgetUsd: m.limits_rule_monthly(),
		requestsPerMinute: m.limits_rule_requests_per_minute(),
		allowedModels: aliases.length ? m.limits_rule_models_aliases() : m.limits_rule_models(),
		allowedConnections: m.limits_rule_connections(),
		cacheTtlSeconds: m.limits_rule_cache()
	});
	const titleOf = (key: LimitKey, label: string) =>
		key === 'requestsPerMinute' && level !== 'token'
			? m.limits_field_requests_per_minute_per_token()
			: label;

	const EMPTY = () => m.limits_empty_warning();

	function scopeName(): string {
		switch (level) {
			case 'organization':
				return m.limits_scope_organization();
			case 'team':
				return m.limits_scope_team();
			case 'project':
				return m.limits_scope_project();
			default:
				return m.limits_scope_token();
		}
	}

	function emptyListsMessage(): string {
		const lists = emptyLists(draft);
		if (lists.length === 2) return m.limits_empty_both();
		return lists[0] === 'allowedModels' ? m.limits_empty_models() : m.limits_empty_connections();
	}

	const LIST_MODES = [
		{ value: 'all', label: m.limits_mode_all() },
		{ value: 'selected', label: m.limits_mode_selected() }
	];
	const CACHE_MODES = [
		{ value: 'unset', label: m.limits_mode_cache_unset() },
		{ value: 'off', label: m.limits_off() },
		{ value: 'on', label: m.limits_mode_cache_on() }
	];

	function stateOf(key: LimitKey): string {
		if (dirty && !embedded && fieldChanged(draft, saved, key)) return m.limits_state_changed();
		const isSet = embedded ? fieldChanged(draft, draftOf(NOTHING_SET), key) : limits[key] !== null;
		return isSet ? m.limits_state_set() : m.limits_state_not_set();
	}

	/** Whether the values may be sent; shows and focuses the first problem otherwise. */
	function valid(root: HTMLElement): boolean {
		submitted = true;
		if (Object.keys(invalid).length === 0) return true;
		onInvalid?.();
		tick().then(() => root.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
		return false;
	}

	function guardOuterForm(root: HTMLElement) {
		const outer = embedded ? root.closest('form') : null;
		const check = (event: Event) => {
			if (valid(root)) return;
			event.preventDefault();
			event.stopImmediatePropagation();
		};
		// capture runs before the handler of use:enhance on the same form
		outer?.addEventListener('submit', check, { capture: true });
		return () => outer?.removeEventListener('submit', check, { capture: true });
	}

	function discard() {
		resets += 1;
		touched = {};
		submitted = false;
		failure = null;
	}

	async function finish(
		result: ActionResult,
		update: (o: { reset: boolean; navigate: boolean }) => Promise<void>
	) {
		if (result.type === 'success') {
			// navigating to the action would close the tab and ask about unsaved changes
			await update({ reset: false, navigate: false });
			discard();
			justSaved = true;
			onSaved?.();
			// the gateway picks the change up a moment later, and "In effect" comes from it
			if (level !== 'organization') reload = setTimeout(refreshAll, 1000);
		} else if (result.type === 'failure') {
			const { message, field } = (result.data ?? {}) as { message?: string; field?: string };
			failure = {
				field,
				message: message ?? m.limits_err_not_saved(),
				draft: JSON.stringify(draft)
			};
			await tick();
			form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
		} else if (result.type === 'error') {
			failure = {
				message: result.status === 403 ? m.limits_err_forbidden() : m.limits_err_server(),
				draft: JSON.stringify(draft)
			};
		} else {
			await update({ reset: false, navigate: false });
		}
	}
</script>

{#snippet context(key: LimitKey, used?: number, cap?: number | null)}
	{const above = $derived(parentLines(parents, key, connections, showTeams))}
	{#if used !== undefined && cap}
		<div class="max-w-sm">
			<UsageBar label={titleOf(key, m.limits_budget_label())} {used} limit={cap} compact />
		</div>
	{/if}
	<div class="text-muted-foreground">
		<p>
			{#if readonly || key !== 'cacheTtlSeconds' || draft.cacheMode !== 'unset'}{stateOf(key)}{/if}
			{#if level !== 'organization' && above.length === 0}{m.limits_no_limit_above()}{/if}
		</p>
		{#each above as line (line.key)}
			<p class="break-words">
				{#if line.teamId}
					<a
						href={resolve('/app/teams/[id]', { id: line.teamId })}
						class="underline underline-offset-2 hover:text-foreground"
					>
						{line.name}
					</a>:
				{:else}
					{line.name}:
				{/if}
				{line.text}
			</p>
		{/each}
	</div>
{/snippet}

{#snippet budget(key: 'dailyBudgetUsd' | 'monthlyBudgetUsd', used?: number)}
	<NumberField
		id={idOf(key)}
		name={key}
		clearLabel={key === 'dailyBudgetUsd'
			? m.limits_clear_daily_budget()
			: m.limits_clear_monthly_budget()}
		bind:value={draft[key]}
		prefix="$"
		decimal
		error={errorOf(key)}
		describedby="{idOf(key)}-rule"
		onblur={() => (touched[key] = true)}
	/>
	{#if used !== undefined && !errorOf(key) && alreadySpent(draft[key], used)}
		{#if fieldChanged(draft, saved, key)}
			<p class="text-attention-ink">
				{m.limits_already_used_after_save({ amount: formatUsd(used) })}
			</p>
		{:else}
			<p class="text-alarm">{m.limits_already_used()}</p>
		{/if}
	{/if}
{/snippet}

{#snippet modelList()}
	{const id = $derived(idOf('allowedModels'))}
	<input type="hidden" name="modelAccess" value={draft.modelAccess} />
	{#if draft.modelAccess === 'selected'}
		{#each draft.allowedModels as value (value)}
			<input type="hidden" name="allowedModels" {value} />
		{/each}
	{/if}
	<RadioOptions
		bind:value={draft.modelAccess}
		options={LIST_MODES}
		labelledby="{id}-label"
		describedby="{id}-rule"
	/>
	{#if draft.modelAccess === 'selected'}
		<ModelRules
			{id}
			bind:values={draft.allowedModels}
			{models}
			{aliases}
			invalid={errorOf('allowedModels') !== undefined}
		/>
		{#if draft.allowedModels.length === 0}<p class="text-alarm">{EMPTY()}</p>{/if}
	{/if}
	{#if errorOf('allowedModels')}<p class="text-alarm">{errorOf('allowedModels')}</p>{/if}
{/snippet}

{#snippet connectionList()}
	{const id = $derived(idOf('allowedConnections'))}
	<input type="hidden" name="connectionAccess" value={draft.connectionAccess} />
	{#if draft.connectionAccess === 'selected'}
		{#each draft.allowedConnections as value (value)}
			<input type="hidden" name="allowedConnections" {value} />
		{/each}
	{/if}
	<RadioOptions
		bind:value={draft.connectionAccess}
		options={LIST_MODES}
		labelledby="{id}-label"
		describedby="{id}-rule"
	/>
	{#if draft.connectionAccess === 'selected'}
		<ConnectionRules
			{id}
			bind:values={draft.allowedConnections}
			{connections}
			labelledby="{id}-label"
		/>
		{#if draft.allowedConnections.length === 0}<p class="text-alarm">{EMPTY()}</p>{/if}
	{/if}
	{#if errorOf('allowedConnections')}
		<p class="text-alarm">{errorOf('allowedConnections')}</p>
	{/if}
{/snippet}

{#snippet cache()}
	{const id = $derived(idOf('cacheTtlSeconds'))}
	<input type="hidden" name="cacheTtlSeconds" value={cacheValue(draft)} />
	<RadioOptions
		bind:value={draft.cacheMode}
		options={CACHE_MODES}
		labelledby="{id}-label"
		describedby="{id}-rule"
	/>
	{#if draft.cacheMode === 'on'}
		<label for={id} class="sr-only">{m.limits_seconds_to_keep()}</label>
		<NumberField
			{id}
			bind:value={draft.cacheTtlSeconds}
			suffix={m.limits_unit_seconds()}
			clearable={false}
			error={errorOf('cacheTtlSeconds')}
			onblur={() => (touched.cacheTtlSeconds = true)}
		/>
	{/if}
{/snippet}

{#snippet control(key: LimitKey)}
	{#if key === 'dailyBudgetUsd'}
		{@render budget(key, spent?.daily)}
	{:else if key === 'monthlyBudgetUsd'}
		{@render budget(key, spent?.monthly)}
	{:else if key === 'requestsPerMinute'}
		<NumberField
			id={idOf(key)}
			name={key}
			clearLabel={m.limits_clear_requests_per_minute()}
			bind:value={draft.requestsPerMinute}
			error={errorOf(key)}
			describedby="{idOf(key)}-rule"
			onblur={() => (touched[key] = true)}
		/>
	{:else if key === 'allowedModels'}
		{@render modelList()}
	{:else if key === 'allowedConnections'}
		{@render connectionList()}
	{:else}
		{@render cache()}
	{/if}
{/snippet}

{#snippet storedValue(key: LimitKey)}
	{const text = $derived(limitText(limits, key, connections))}
	{#if Array.isArray(limits[key]) && limits[key].length === 0}
		<p class="text-alarm">{EMPTY()}</p>
	{:else if text}
		<p class="font-medium break-words first-letter:uppercase">{text}</p>
	{/if}
{/snippet}

{#snippet rows()}
	<div class="@container/limits" {@attach guardOuterForm}>
		{#each LIMIT_FIELDS as { key, label } (key)}
			{const used = $derived(
				key === 'dailyBudgetUsd'
					? spent?.daily
					: key === 'monthlyBudgetUsd'
						? spent?.monthly
						: undefined
			)}
			{const cap = $derived(
				key === 'dailyBudgetUsd' || key === 'monthlyBudgetUsd' ? limits[key] : undefined
			)}
			<LimitRow
				id={idOf(key)}
				title={titleOf(key, label())}
				rule={rules[key]}
				{readonly}
				single={!readonly &&
					(key === 'dailyBudgetUsd' || key === 'monthlyBudgetUsd' || key === 'requestsPerMinute')}
			>
				{#if readonly}{@render storedValue(key)}{:else}{@render control(key)}{/if}
				{@render context(key, used, cap)}
				{#if key === 'monthlyBudgetUsd'}
					<p class="text-muted-foreground">
						{m.limits_only_priced()}
						{#if unpriced > 0}
							{m.limits_unpriced({ count: unpriced, shown: formatCount(unpriced) })}
							{#if maySetPrices}
								<a href={resolve('/app/models')} class="text-primary underline underline-offset-2">
									{m.limits_set_prices()}
								</a>
							{/if}
						{/if}
					</p>
				{/if}
			</LimitRow>
		{/each}
	</div>
{/snippet}

{#if readonly || embedded}
	{@render rows()}
{:else}
	<form
		bind:this={form}
		method="post"
		{action}
		novalidate
		oninput={() => (justSaved = false)}
		use:enhance={({ cancel: stop, formElement }) => {
			if (pending || !valid(formElement)) return stop();
			if (emptyLists(draft).length && !confirmed) {
				confirming = true;
				return stop();
			}
			confirmed = false;
			pending = true;
			return async ({ result, update }) => {
				await finish(result, update);
				pending = false;
			};
		}}
	>
		{@render rows()}
		{#if dirty || pending}
			<div
				class="sticky bottom-0 z-20 mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 border-t bg-background py-3"
			>
				<p class="mr-auto font-medium" role="status">{m.limits_unsaved()}</p>
				<Button variant="ghost" onclick={discard}>{m.limits_discard()}</Button>
				<SubmitButton {pending}>{m.limits_save()}</SubmitButton>
				{#if formMessage}<div class="basis-full"><FormError message={formMessage} /></div>{/if}
			</div>
		{:else if justSaved}
			<p class="mt-2 border-t py-4 text-muted-foreground" role="status">
				{m.limits_saved()}
			</p>
		{/if}
	</form>
	<UnsavedGuard {dirty} />

	<AlertDialog.Root bind:open={confirming}>
		<AlertDialog.Content
			class="gap-5 rounded-xl"
			onOpenAutoFocus={(event) => {
				event.preventDefault();
				cancel?.focus();
			}}
		>
			<AlertDialog.Header class="place-items-start text-left">
				<AlertDialog.Title class="text-base font-semibold">
					{m.limits_refuse_title({ name: name ?? scopeName() })}
				</AlertDialog.Title>
				<AlertDialog.Description class="text-sm">
					{emptyListsMessage()}
				</AlertDialog.Description>
			</AlertDialog.Header>
			<div class="flex flex-wrap justify-end gap-2">
				<AlertDialog.Cancel type="button" class="border-edge" bind:ref={cancel}>
					{m.limits_cancel()}
				</AlertDialog.Cancel>
				<AlertDialog.Action
					class="bg-destructive text-destructive-foreground hover:bg-destructive/85"
					onclick={() => {
						confirmed = true;
						confirming = false;
						form?.requestSubmit();
					}}
				>
					{m.limits_save_anyway()}
				</AlertDialog.Action>
			</div>
		</AlertDialog.Content>
	</AlertDialog.Root>
{/if}
