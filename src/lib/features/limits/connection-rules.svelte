<script lang="ts">
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { m } from '#lib/paraglide/messages.js';

	let {
		id,
		values = $bindable(),
		connections,
		labelledby
	}: {
		id: string;
		values: string[];
		connections: { id: string; label: string; slug: string }[];
		labelledby: string;
	} = $props();

	const toggle = (value: string, on: boolean) =>
		(values = on ? [...values, value] : values.filter((v) => v !== value));
</script>

{#if connections.length}
	<div
		role="group"
		aria-labelledby={labelledby}
		class="grid max-w-xl gap-x-6 @lg/limits:grid-cols-2"
	>
		{#each connections as c (c.id)}
			<label
				for="{id}-{c.id}"
				class="flex min-h-9 min-w-0 items-center gap-2.5 pointer-coarse:min-h-11"
			>
				<Checkbox
					id="{id}-{c.id}"
					bind:checked={() => values.includes(c.id), (on) => toggle(c.id, on)}
				/>
				<span class="min-w-0 truncate">
					{c.label}
					{#if c.label !== c.slug}
						<code class="ml-1 text-xs text-muted-foreground">{c.slug}</code>
					{/if}
				</span>
			</label>
		{/each}
	</div>
{:else}
	<p class="text-muted-foreground">{m.limits_no_provider()}</p>
{/if}
