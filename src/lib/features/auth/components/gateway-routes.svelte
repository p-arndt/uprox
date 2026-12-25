<script lang="ts">
	import ModelMark from '#lib/components/brand/model-mark.svelte';
	import { modelColours } from '#lib/components/brand/model-colours.ts';
	import ProjectMark from '#lib/components/brand/project-mark.svelte';
	import { projectColours, projectFill } from '#lib/components/brand/project-colours.ts';

	// One side of the sign-in card, which stands where the gateway stands: projects send into it,
	// providers receive from it. Decoration only, so it names nothing and shows no figures.
	let {
		side,
		still = false,
		paused = false
	}: {
		side: 'in' | 'out';
		/** the routes without any traffic */
		still?: boolean;
		paused?: boolean;
	} = $props();

	const PROJECTS = ['search', 'support', 'reports', 'assistant', 'billing'];
	// "local" has no maker and stands for models that people host themselves.
	const PROVIDERS = ['openai', 'gemini', 'claude', 'local', 'meta'];
	/** Where each mark stands: distance from the card and height, both as a share of the side. */
	const PLACES = [
		{ x: 0.5, y: 0.13 },
		{ x: 0.8, y: 0.3 },
		{ x: 0.62, y: 0.5 },
		{ x: 0.84, y: 0.69 },
		{ x: 0.48, y: 0.87 }
	];
	/** The routes meet the card this far apart. */
	const PORT_GAP = 14;
	/** Seconds between two requests, and until one has crossed the card. */
	const BEAT = 1.25;
	const CROSSING = 1.6;
	/** The place of each route in the sequence; a request does not leave where it came in. */
	const TURNS = { in: [0, 3, 1, 4, 2], out: [2, 0, 3, 1, 4] } as const;

	const projects = projectColours(PROJECTS);
	// Charts keep Meta apart from Google by its hue; here the route has to match the logo.
	const providers = modelColours(PROVIDERS).set('meta', 'var(--series-1)');

	let width = $state(0);
	let height = $state(0);

	const routes = $derived(
		PLACES.map((place, i) => {
			const incoming = side === 'in';
			const name = (incoming ? PROJECTS : PROVIDERS)[i] ?? '';
			const project = projects.get(name);
			const port = height / 2 + (i - (PLACES.length - 1) / 2) * PORT_GAP;
			const far = (incoming ? 1 - place.x : place.x) * width;
			const near = incoming ? width : 0;
			const bend = (near + far) / 2;
			const y = place.y * height;
			return {
				name,
				project,
				colour: incoming ? project && projectFill(project) : providers.get(name),
				left: `${(incoming ? 1 - place.x : place.x) * 100}%`,
				top: `${place.y * 100}%`,
				delay: `${(TURNS[side][i] ?? 0) * BEAT + (incoming ? 0 : CROSSING) + 1.2}s`,
				// drawn the way a request travels, because the signal follows the path
				path: incoming
					? `M${far},${y} C${bend},${y} ${bend},${port} ${near},${port}`
					: `M${near},${port} C${bend},${port} ${bend},${y} ${far},${y}`
			};
		})
	);
</script>

<div
	class="relative h-full min-w-0 max-lg:hidden"
	class:paused
	bind:clientWidth={width}
	bind:clientHeight={height}
	aria-hidden="true"
	style:--cycle="{PLACES.length * BEAT}s"
>
	{#if width && height}
		<svg {width} {height} class="absolute inset-0 overflow-visible" fill="none">
			{#each routes as route (route.name)}
				<path d={route.path} pathLength="100" class="route" />
				{#if !still}
					<g style:--delay={route.delay} style:stroke={route.colour}>
						<path d={route.path} pathLength="100" class="signal trail" />
						<path d={route.path} pathLength="100" class="signal" />
						<path d={route.path} pathLength="100" class="rush" />
					</g>
				{/if}
			{/each}
		</svg>
	{/if}
	{#each routes as route, i (route.name)}
		<span
			class="mark absolute -translate-1/2"
			style:left={route.left}
			style:top={route.top}
			style:--order={i}
		>
			{#if route.project}
				<ProjectMark name={route.name} colour={route.project} class="size-10" />
			{:else}
				<ModelMark model={route.name} class="size-12" />
			{/if}
			{#if !still && side === 'out'}
				<span
					class="arrival absolute inset-0 rounded-lg"
					style:--delay={route.delay}
					style:--colour={route.colour}
				></span>
			{/if}
		</span>
	{/each}
</div>

<style>
	.route {
		stroke: color-mix(in oklab, var(--edge) 45%, var(--field));
		stroke-width: 1.25;
		stroke-dasharray: 100;
		animation: draw 1.1s cubic-bezier(0.65, 0, 0.2, 1) both;
	}
	.signal,
	.rush {
		stroke-width: 3;
		stroke-linecap: round;
		stroke-dasharray: 9 200;
		/* before its start, so that the round cap does not show */
		stroke-dashoffset: 12;
	}
	.signal {
		animation: travel var(--cycle) var(--delay) linear infinite both;
	}
	.trail {
		stroke-width: 1.75;
		stroke-dasharray: 34 200;
		stroke-dashoffset: 37;
		opacity: 0.35;
		animation-name: trail;
	}
	/* While the form is being sent, every route carries something. */
	.rush {
		display: none;
		animation: rush 0.8s linear infinite;
	}
	:global([data-auth-stage]:has(button[aria-disabled='true'])) .rush {
		display: inline;
	}
	.mark {
		animation: settle 0.5s calc(0.25s + var(--order) * 0.07s) cubic-bezier(0.2, 0.9, 0.3, 1.2) both;
	}
	.arrival {
		border: 2px solid var(--colour);
		opacity: 0;
		animation: arrive var(--cycle) var(--delay) ease-out infinite both;
	}
	.paused :is(.signal, .arrival, .rush) {
		animation-play-state: paused;
	}

	@keyframes draw {
		from {
			stroke-dashoffset: 100;
		}
	}
	@keyframes settle {
		from {
			opacity: 0;
			scale: 0.7;
		}
	}
	/* 25% of the cycle is the way along one route; the rest of it belongs to the others. */
	@keyframes travel {
		0% {
			stroke-dashoffset: 12;
			animation-timing-function: cubic-bezier(0.45, 0, 0.55, 1);
		}
		25%,
		100% {
			stroke-dashoffset: -103;
		}
	}
	@keyframes trail {
		0% {
			stroke-dashoffset: 37;
			animation-timing-function: cubic-bezier(0.45, 0, 0.55, 1);
		}
		25% {
			stroke-dashoffset: -78;
			animation-timing-function: ease-out;
		}
		32%,
		100% {
			stroke-dashoffset: -103;
		}
	}
	@keyframes rush {
		to {
			stroke-dashoffset: -103;
		}
	}
	@keyframes arrive {
		0%,
		21% {
			opacity: 0;
			scale: 1;
		}
		24% {
			opacity: 0.9;
		}
		38%,
		100% {
			opacity: 0;
			scale: 1.45;
		}
	}

	/* The global rule would cut the loops to one invisible run; without them nothing is left over. */
	@media (prefers-reduced-motion: reduce) {
		.signal,
		.rush,
		.arrival {
			display: none !important;
		}
	}
</style>
