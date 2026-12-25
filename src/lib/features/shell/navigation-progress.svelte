<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { navigating } from '$app/state';
</script>

{#if navigating.to}
	<div class="track" role="progressbar" aria-label={m.navigation_progress_label()}>
		<div class="bar"></div>
	</div>
{/if}

<style>
	.track {
		position: fixed;
		inset: 0 0 auto;
		z-index: 60;
		height: 2px;
		pointer-events: none;
	}
	/* The delay keeps fast navigations from flashing a line. */
	.bar {
		height: 100%;
		background: var(--primary);
		transform: scaleX(0);
		transform-origin: left;
		animation: advance 8s cubic-bezier(0.1, 0.7, 0.2, 1) 150ms forwards;
	}
	@keyframes advance {
		from {
			transform: scaleX(0.08);
		}
		to {
			transform: scaleX(0.92);
		}
	}
</style>
