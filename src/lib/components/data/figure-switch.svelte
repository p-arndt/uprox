<script lang="ts" module>
	export interface Figure<K extends string> {
		key: K;
		label: string;
		value: string;
		/** the longest value while pointing around, so that the neighbours stay put */
		widest: string;
		/** against the period before, such as "+8%"; empty without one */
		change: string;
		/** the change needs a look */
		worrying?: boolean;
		/** cannot be drawn as the chart is split now */
		disabled?: boolean;
	}
</script>

<script lang="ts" generics="K extends string">
	import { m } from '#lib/paraglide/messages.js';
	// The figures are the switch: all of them can be read, the one the chart shows is large.
	let {
		selected,
		figures,
		comparable,
		onchange
	}: {
		selected: K;
		figures: Figure<K>[];
		/** whether the changes apply; hidden otherwise, but their room stays */
		comparable: boolean;
		onchange: (key: K) => void;
	} = $props();

	/** Only the cents step back; the decimals of "1.2M" are part of the number. */
	const partsOf = (value: string) => (value.startsWith('$') ? value.split('.') : [value]);
</script>

<!-- The height is fixed: while one figure shrinks and the other grows, both are briefly
     smaller than the large size, and the page below would move up and down. -->
<div role="group" aria-label={m.figure_switch_label()} class="flex gap-x-6 sm:gap-x-10">
	{#each figures as figure (figure.key)}
		{const active = $derived(selected === figure.key)}
		{const [units, cents] = $derived(partsOf(figure.value))}
		<button
			type="button"
			aria-pressed={active}
			disabled={figure.disabled}
			onclick={() => onchange(figure.key)}
			class="group relative flex h-21 flex-col justify-end rounded-sm pb-4 text-left transition-colors duration-200 sm:h-24 {active
				? 'text-foreground'
				: 'text-muted-foreground enabled:hover:text-foreground'}"
		>
			<span class="flex items-baseline gap-2 text-base font-medium">
				{figure.label}
				{#if figure.change}
					<span
						class="inline-block min-w-[5ch] text-sm tabular-nums {figure.worrying
							? 'text-attention-ink'
							: 'text-muted-foreground'} {active ? '' : 'max-xl:hidden'} {comparable
							? ''
							: 'invisible'}"
					>
						{figure.change}
					</span>
				{/if}
			</span>
			<span
				class="mt-2 grid leading-none font-medium tabular-nums transition-[font-size,letter-spacing] duration-300 ease-out {active
					? 'text-[2.25rem] tracking-[-0.04em] sm:text-[3rem]'
					: 'text-xl tracking-[-0.02em] sm:text-2xl'}"
			>
				<span class="invisible col-start-1 row-start-1" aria-hidden="true">{figure.widest}</span>
				<span class="col-start-1 row-start-1">
					{units}{#if cents}<span
							class="transition-opacity duration-300 {active ? 'opacity-50' : ''}"
						>
							.{cents}
						</span>{/if}
				</span>
			</span>
			<span
				class="absolute inset-x-0 bottom-0 h-0.5 origin-left rounded-full transition-[scale,background-color] duration-300 ease-out {active
					? 'scale-x-100 bg-foreground'
					: 'scale-x-0 bg-edge group-enabled:group-hover:scale-x-100'}"
				aria-hidden="true"
			></span>
		</button>
	{/each}
</div>
