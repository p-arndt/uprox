<script lang="ts">
	// A gate valve as drawn on a process diagram: two triangles that meet at the seat.
	// The gateway is that valve, on the line between clients and providers.
	let { class: className = 'size-5' }: { class?: string } = $props();
</script>

<svg viewBox="0 0 24 24" class="shrink-0 {className}" aria-hidden="true">
	<path
		d="M1.5 4.6v14.8a1 1 0 0 0 1.55.83L11.4 14.6V9.4L3.05 3.77A1 1 0 0 0 1.5 4.6Z"
		fill="currentColor"
	/>
	<path
		d="M22.5 4.6v14.8a1 1 0 0 1-1.55.83L12.6 14.6V9.4l8.35-5.63a1 1 0 0 1 1.55.83Z"
		class="fill-primary"
	/>
</svg>
