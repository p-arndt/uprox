<script lang="ts">
	import FormField from '#lib/components/form/form-field.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import SelectField from '#lib/components/form/select-field.svelte';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { ENDPOINT_INFO, ENDPOINTS, type EndpointBundleId } from '#lib/scopes.ts';
	import { endpointOptions } from './token-form';

	let {
		bundle = $bindable(),
		selected = $bindable(),
		error
	}: { bundle: EndpointBundleId; selected: string[]; error?: string } = $props();

	const uid = $props.id();
	const bundleOptions = endpointOptions();
</script>

<div class="grid gap-3">
	<FormField label={m.tokens_label_endpoints()}>
		{#snippet children(control)}
			<SelectField
				{...control}
				name="bundle"
				bind:value={() => bundle, (next) => (bundle = next as EndpointBundleId)}
				options={bundleOptions}
			/>
		{/snippet}
	</FormField>
	{#if bundle === 'custom'}
		<div role="group" aria-label={m.tokens_allowed_endpoints()} class="grid gap-1">
			{#each ENDPOINTS as endpoint (endpoint)}
				<label
					for="{uid}-{endpoint}"
					class="flex min-h-9 items-start gap-2.5 py-1 pointer-coarse:min-h-11"
				>
					<Checkbox
						id="{uid}-{endpoint}"
						name="endpoints"
						value={endpoint}
						class="mt-0.5"
						aria-invalid={error ? true : undefined}
						bind:checked={
							() => selected.includes(endpoint),
							(on) =>
								(selected = on ? [...selected, endpoint] : selected.filter((e) => e !== endpoint))
						}
					/>
					<span class="min-w-0">
						{ENDPOINT_INFO[endpoint].label()}
						<span class="block text-xs break-words text-muted-foreground">
							{ENDPOINT_INFO[endpoint].description()}
						</span>
					</span>
				</label>
			{/each}
		</div>
	{/if}
	{#if error}<p class="text-alarm" role="alert">{error}</p>{/if}
</div>
