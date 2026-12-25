<script lang="ts" module>
	/** Spread onto the control: it ties label, hint and error to it. */
	export interface FieldControl {
		id: string;
		'aria-describedby': string | undefined;
		'aria-invalid': true | undefined;
	}
</script>

<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import type { Snippet } from 'svelte';
	import { Label } from '#lib/components/ui/label/index.js';

	let {
		label,
		hint,
		error,
		optional = false,
		class: className = '',
		children
	}: {
		label: string;
		/** visible help; not a tooltip, which touch and keyboard users miss */
		hint?: string | Snippet;
		/** says how to fix it; replaces the hint */
		error?: string | null;
		/** marks the field as optional; required is the default and unmarked */
		optional?: boolean;
		/** width, e.g. 'max-w-xs' for short values */
		class?: string;
		children: Snippet<[FieldControl]>;
	} = $props();

	const id = $props.id();
	const control = $derived<FieldControl>({
		id,
		'aria-describedby': error || hint ? `${id}-help` : undefined,
		'aria-invalid': error ? true : undefined
	});
</script>

<div class="flex min-w-0 flex-col gap-1.5 {className}">
	<Label for={id} class="leading-5 font-medium">
		{label}
		{#if optional}<span class="font-normal text-muted-foreground">
				{m.form_field_optional()}
			</span>{/if}
	</Label>
	{@render children(control)}
	{#if error}
		<p id="{id}-help" class="text-alarm">{error}</p>
	{:else if hint}
		<p id="{id}-help" class="text-muted-foreground">
			{#if typeof hint === 'string'}{hint}{:else}{@render hint()}{/if}
		</p>
	{/if}
</div>
