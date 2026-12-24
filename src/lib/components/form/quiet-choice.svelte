<script lang="ts" generics="V extends string">
	// A few choices about how something is shown, not what: quieter than a control with an edge.
	let {
		label,
		value,
		options,
		onchange
	}: {
		/** written in front of the choices */
		label: string;
		value: V;
		options: readonly { value: V; label: string }[];
		onchange: (value: V) => void;
	} = $props();
</script>

<div role="group" aria-label={label} class="flex shrink-0 items-center gap-1">
	<span class="mr-1.5 text-muted-foreground" aria-hidden="true">{label}</span>
	{#each options as option (option.value)}
		<button
			type="button"
			aria-pressed={value === option.value}
			onclick={() => onchange(option.value)}
			class="h-8 rounded-lg px-2.5 font-medium pointer-coarse:h-11 {value === option.value
				? 'bg-muted text-foreground'
				: 'text-muted-foreground hover:text-foreground'}"
		>
			{option.label}
		</button>
	{/each}
</div>
