<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { untrack } from 'svelte';
	import Combobox from '#lib/components/form/combobox.svelte';
	import FormField from '#lib/components/form/form-field.svelte';
	import type { SelectOption } from '#lib/components/form/form-options.ts';
	import SearchInput from '#lib/components/form/search-input.svelte';
	import SelectField from '#lib/components/form/select-field.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import FilterChip from '#lib/features/usage/components/filter-chip.svelte';
	import SegmentedControl from '#lib/features/usage/components/segmented-control.svelte';
	import type { RequestFilter, RequestRange, RequestStatusFilter } from '#lib/request-view.ts';

	type EntityKey = 'teamId' | 'projectId' | 'tokenId' | 'connectionId' | 'environment';

	let {
		filter,
		options,
		showTeams,
		showProjects,
		onchange
	}: {
		filter: RequestFilter;
		options: {
			teams: SelectOption[];
			projects: SelectOption[];
			tokens: (SelectOption & { projectName: string })[];
			connections: SelectOption[];
			environments: SelectOption[];
		};
		showTeams: boolean;
		showProjects: boolean;
		/** receives the whole next filter */
		onchange: (next: RequestFilter) => void;
	} = $props();

	const STATUSES = [
		{ value: 'all', label: m.requests_filter_all() },
		{ value: 'ok', label: m.requests_filter_ok() },
		{ value: 'denied', label: m.requests_filter_refused() },
		{ value: 'error', label: m.requests_filter_failed() }
	] as const;
	const RANGES = [
		{ value: '', label: m.requests_range_any() },
		{ value: '1h', label: m.requests_range_1h() },
		{ value: '24h', label: m.requests_range_24h() },
		{ value: '7d', label: m.requests_range_7d() },
		{ value: '30d', label: m.requests_range_30d() }
	];
	const TYPING_PAUSE_MS = 300;

	const entities = $derived<
		{ key: EntityKey; label: string; search: string; options: SelectOption[] }[]
	>([
		...(showTeams
			? [
					{
						key: 'teamId',
						label: m.requests_filter_team(),
						search: m.requests_search_teams(),
						options: options.teams
					} as const
				]
			: []),
		...(showProjects
			? [
					{
						key: 'projectId',
						label: m.requests_filter_project(),
						search: m.requests_search_projects(),
						options: options.projects
					} as const
				]
			: []),
		{
			key: 'tokenId',
			label: m.requests_filter_token(),
			search: m.requests_search_tokens(),
			options: options.tokens.map((t) => ({
				value: t.value,
				label: showProjects ? `${t.label} (${t.projectName})` : t.label
			}))
		},
		{
			key: 'connectionId',
			label: m.requests_filter_connection(),
			search: m.requests_search_connections(),
			options: options.connections
		},
		{
			key: 'environment',
			label: m.requests_filter_environment(),
			search: m.requests_search_environments(),
			options: options.environments
		}
	]);
	const chips = $derived(entities.filter((e) => filter[e.key]));
	const active = $derived(chips.length > 0 || !!(filter.q || filter.status || filter.range));

	let more = $state(false);
	const id = $props.id();

	let query = $state(untrack(() => filter.q ?? ''));
	let timer: ReturnType<typeof setTimeout> | undefined;

	// Follows the URL (Back, "Clear filters"), but an answer to an earlier text must not
	// overwrite what is being typed.
	$effect(() => {
		const applied = filter.q ?? '';
		if (!timer && untrack(() => query.trim()) !== applied) query = applied;
	});

	function search(next: string) {
		query = next;
		clearTimeout(timer);
		timer = setTimeout(() => {
			timer = undefined;
			const q = query.trim() || undefined;
			if (q !== filter.q) onchange({ ...filter, q });
		}, TYPING_PAUSE_MS);
	}

	function stopTyping() {
		clearTimeout(timer);
		timer = undefined;
	}

	function clear() {
		stopTyping();
		query = '';
		onchange({});
	}

	function set(patch: RequestFilter) {
		stopTyping();
		onchange({ ...filter, q: query.trim() || undefined, ...patch });
	}

	$effect(() => stopTyping);

	const nameOf = (entity: (typeof entities)[number]) =>
		entity.options.find((o) => o.value === filter[entity.key])?.label ?? filter[entity.key] ?? '';
</script>

<search class="grid gap-3" aria-label={m.nav_requests()}>
	<div class="flex flex-wrap items-center gap-3">
		<SearchInput
			bind:value={() => query, search}
			label={m.requests_search_label()}
			class="w-full md:w-88"
		/>
		<SegmentedControl
			label={m.requests_status_label()}
			value={filter.status ?? 'all'}
			options={STATUSES}
			onchange={(value) =>
				set({ status: value === 'all' ? undefined : (value as RequestStatusFilter) })}
			class="max-sm:w-full max-sm:*:flex-1"
		/>
		<SelectField
			aria-label={m.requests_range_label()}
			value={filter.range ?? ''}
			options={RANGES}
			onValueChange={(value) => set({ range: (value || undefined) as RequestRange | undefined })}
			class="w-40 max-sm:flex-1"
		/>
		<Button
			variant="outline"
			class="border-edge font-normal"
			aria-expanded={more}
			aria-controls={id}
			onclick={() => (more = !more)}
		>
			{m.requests_more_filters()}
		</Button>
		{#each chips as chip (chip.key)}
			<FilterChip
				name={chip.label}
				value={nameOf(chip)}
				onremove={() => set({ [chip.key]: undefined })}
			/>
		{/each}
		{#if active}<Button variant="ghost" onclick={clear}>{m.requests_clear_filters()}</Button>{/if}
	</div>
	<div {id} hidden={!more} class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
		{#each entities as entity (entity.key)}
			<FormField label={entity.label}>
				{#snippet children(control)}
					<Combobox
						{...control}
						options={entity.options}
						placeholder={m.requests_any()}
						searchLabel={entity.search}
						bind:value={() => filter[entity.key] ?? '', (value) => set({ [entity.key]: value })}
					/>
				{/snippet}
			</FormField>
		{/each}
	</div>
</search>
