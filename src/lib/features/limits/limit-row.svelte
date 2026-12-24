<script lang="ts">
	import type { Snippet } from 'svelte';

	// One setting: what it is and its rule on the left, the control on the right. Stacks
	// by the width of the surrounding form, so it also fits a dialog.
	let {
		id,
		title,
		rule,
		single = false,
		readonly = false,
		children
	}: {
		/** the control's id; the title gets `{id}-label` and the rule `{id}-rule` */
		id: string;
		title: string;
		rule?: string;
		/** one control that the title can label; otherwise a group refers to the title */
		single?: boolean;
		/** plain text on the right, so the title needs no offset */
		readonly?: boolean;
		children: Snippet;
	} = $props();
</script>

<div
	class="grid gap-x-10 gap-y-3 border-t py-5 first:border-t-0 first:pt-0 @2xl/limits:grid-cols-[17rem_minmax(0,1fr)] @4xl/limits:grid-cols-2"
>
	<!-- the offset lines the title up with the text inside a control of 36px -->
	<div class="min-w-0 {readonly ? '' : '@2xl/limits:pt-2'}">
		{#if single}
			<label for={id} id="{id}-label" class="font-medium">{title}</label>
		{:else}
			<p id="{id}-label" class="font-medium">{title}</p>
		{/if}
		{#if rule}
			<p id="{id}-rule" class="mt-0.5 max-w-[60ch] text-muted-foreground">{rule}</p>
		{/if}
	</div>
	<div class="grid min-w-0 content-start gap-2">{@render children()}</div>
</div>
