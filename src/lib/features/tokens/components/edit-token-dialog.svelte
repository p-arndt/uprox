<script lang="ts" module>
	import type { TokenFormValues } from '#lib/features/tokens/components/token-form.svelte';

	export interface EditTokenValues extends TokenFormValues {
		/** current expiry; `undefined` when the caller doesn't know it (shown without a date) */
		expiresAt?: Date | string | null;
		/** whether the secret is currently stored for re-copying; `undefined` hides the switch */
		recopyable?: boolean;
	}
</script>

<script lang="ts">
	import TokenForm, {
		type EnvironmentOption
	} from '#lib/features/tokens/components/token-form.svelte';
	import EntityDialog from '#lib/components/form/entity-dialog.svelte';
	import type {
		InstanceDefaults,
		ProjectLayerRow
	} from '#lib/features/templates/effective-config.ts';
	import type { InlineLimitRow } from '#lib/features/templates/inline-limits.ts';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import SelectField from '#lib/components/form/select-field.svelte';
	import { formatDateTime } from '#lib/format.ts';
	import { SANDBOX_CHOICE, sandboxExpiryOptions } from '#lib/features/tokens/token-helpers.ts';

	let {
		editing,
		onClose,
		templates,
		providers,
		projects,
		teams = [],
		environments = [],
		canCreateProject = false,
		defaults,
		modelSuggestions = [],
		message,
		sandboxDays
	}: {
		editing: EditTokenValues | null;
		onClose: () => void;
		templates: (InlineLimitRow & { id: string; name: string })[];
		providers: { id: string; label: string }[];
		projects: (ProjectLayerRow & {
			name: string;
			createdAt?: Date | string;
			teamId?: string | null;
		})[];
		/** the org's teams, for the scope breadcrumb */
		teams?: { id: string; name: string }[];
		environments?: EnvironmentOption[];
		canCreateProject?: boolean;
		/** instance defaults, so blank limit fields can show what they inherit */
		defaults?: InstanceDefaults;
		modelSuggestions?: string[];
		message?: string;
		/** the sandbox lifetime in days, offered as the project choice for sandbox tokens */
		sandboxDays?: number;
	} = $props();

	// 'keep' must match KEEP_EXPIRY in $lib/server/token-actions
	const standardExpiry = [
		{ value: '0', label: 'Never' },
		{ value: '30', label: '30 days from now' },
		{ value: '90', label: '90 days from now' },
		{ value: '365', label: '1 year from now' }
	];
	// A sandbox token cannot outlive the sandbox lifetime, so the edit form caps it
	// exactly as the create form does: "Never" and anything later are not offered.
	const expiryOptions = $derived([
		{ value: 'keep', label: 'Keep current' },
		...(editing?.projectId === SANDBOX_CHOICE && sandboxDays !== undefined
			? sandboxExpiryOptions(standardExpiry, sandboxDays)
			: standardExpiry)
	]);

	let expiresInDays = $state('keep');
	let recopyable = $state(false);
	// re-seed per opened token; the form itself remounts on id via {#key}
	$effect(() => {
		expiresInDays = 'keep';
		recopyable = editing?.recopyable ?? false;
	});

	const currentExpiry = $derived.by(() => {
		if (!editing || editing.expiresAt === undefined) return null;
		if (editing.expiresAt === null) return 'Currently never expires.';
		const past = new Date(editing.expiresAt).getTime() < Date.now();
		return `${past ? 'Expired' : 'Currently expires'} ${formatDateTime(editing.expiresAt)}.`;
	});
</script>

<!-- edit token: change its name, project, limits and access in place -->
<EntityDialog
	open={editing !== null}
	{onClose}
	title="Edit token"
	description="Adjust this token's name, project, limits and access. The secret itself never changes."
	class="max-h-[88vh] overflow-y-auto sm:max-w-lg"
>
	{#if editing}
		{#key editing.id}
			<TokenForm
				action="?/update"
				submitLabel="Save token"
				pendingLabel="Saving…"
				idPrefix="edit"
				values={editing}
				{templates}
				{providers}
				{projects}
				{teams}
				{environments}
				{canCreateProject}
				{sandboxDays}
				{defaults}
				{modelSuggestions}
				{message}
			>
				{#snippet afterProjectFields()}
					<div class="space-y-2">
						<Label for="edit-expiresInDays">Expires</Label>
						<SelectField
							id="edit-expiresInDays"
							name="expiresInDays"
							bind:value={expiresInDays}
							options={expiryOptions}
						/>
						{#if currentExpiry}
							<p class="text-xs text-muted-foreground">{currentExpiry}</p>
						{/if}
					</div>
				{/snippet}
				{#snippet advancedFields()}
					{#if editing?.recopyable !== undefined}
						{#if editing.recopyable}
							<input type="hidden" name="recopyable" value={String(recopyable)} />
						{/if}
						<div class="space-y-1.5 rounded-lg border p-3">
							<div class="flex items-center justify-between gap-4">
								<Label for="edit-recopyable">Allow re-copying later</Label>
								<Switch
									id="edit-recopyable"
									bind:checked={recopyable}
									disabled={!editing.recopyable}
								/>
							</div>
							<p class="text-xs text-muted-foreground">
								{#if !editing.recopyable}
									This token's secret isn't stored, so re-copying can't be turned on.
								{:else if recopyable}
									The secret is stored encrypted so it can be revealed again.
								{:else}
									Saving deletes the stored secret. Re-copying can't be turned back on.
								{/if}
							</p>
						</div>
					{/if}
				{/snippet}
			</TokenForm>
		{/key}
	{/if}
</EntityDialog>
