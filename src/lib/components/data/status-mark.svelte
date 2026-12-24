<script lang="ts" module>
	export type Status = 'normal' | 'attention' | 'alarm' | 'off' | 'pending';
</script>

<script lang="ts">
	let { status, label }: { status: Status; label: string } = $props();
</script>

<!-- Shape first, colour second: each state is readable in greyscale. -->
<span class="inline-flex min-w-0 items-baseline gap-2">
	<svg viewBox="0 0 10 10" class="size-2.5 shrink-0" aria-hidden="true">
		{#if status === 'normal'}
			<circle cx="5" cy="5" r="4" class="fill-good" />
		{:else if status === 'attention'}
			<path
				d="M5 1.4 8.9 8.4H1.1Z"
				class="fill-attention stroke-attention"
				stroke-width="1.6"
				stroke-linejoin="round"
			/>
		{:else if status === 'alarm'}
			<rect x=".5" y=".5" width="9" height="9" rx="1.5" class="fill-alarm" />
		{:else if status === 'off'}
			<circle cx="5" cy="5" r="3.5" fill="none" stroke-width="1.4" class="stroke-edge" />
		{:else}
			<circle
				cx="5"
				cy="5"
				r="3.5"
				fill="none"
				stroke-width="1.4"
				class="stroke-muted-foreground"
			/>
			<path d="M5 1.5a3.5 3.5 0 0 0 0 7Z" class="fill-muted-foreground" />
		{/if}
	</svg>
	<span class="min-w-0">{label}</span>
</span>
