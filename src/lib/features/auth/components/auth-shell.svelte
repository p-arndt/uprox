<script lang="ts">
	import type { Snippet } from 'svelte';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import Boxes from '@lucide/svelte/icons/boxes';
	import ScrollText from '@lucide/svelte/icons/scroll-text';
	import LogoMark from '#lib/components/brand/logo-mark.svelte';

	// The split-screen frame shared by the sign-in, first-run setup and invitation
	// pages: a brand panel with the feature pitch on large screens, and the form
	// column. The brand panel is a fixed dark surface in both color modes, so the
	// lime stem of the mark keeps its contrast.

	let {
		title,
		description,
		children
	}: {
		title: string;
		/** the lede under the heading */
		description: Snippet;
		/** the sign-in forms */
		children: Snippet;
	} = $props();

	const features = [
		{ icon: KeyRound, text: 'Issue scoped, revocable machine tokens' },
		{ icon: Boxes, text: 'One OpenAI-compatible gateway for every provider' },
		{ icon: ScrollText, text: 'Template enforcement and full audit trail' }
	];
</script>

<div class="grid min-h-svh lg:grid-cols-2">
	<!-- brand panel -->
	<div
		class="relative hidden flex-col justify-between overflow-hidden bg-[oklch(0.19_0.008_60)] p-12 text-[oklch(0.96_0.008_75)] lg:flex"
	>
		<div
			class="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_90%_0%,color-mix(in_oklch,var(--brand)_18%,transparent),transparent_55%)]"
		></div>
		<div class="relative flex items-center gap-2.5 font-display text-2xl leading-none display-type">
			<LogoMark class="size-9" accent="var(--brand)" />
			uprox
		</div>
		<div class="relative space-y-8">
			<h1 class="max-w-md font-display text-4xl leading-[1.1] display-type">
				The identity &amp; access gateway for your AI workloads.
			</h1>
			<ul class="space-y-3">
				{#each features as f (f.text)}
					<li class="flex items-center gap-3 text-sm text-[oklch(0.96_0.008_75/0.6)]">
						<f.icon class="size-4 shrink-0 text-brand" />
						{f.text}
					</li>
				{/each}
			</ul>
		</div>
		<p class="relative text-xs text-[oklch(0.96_0.008_75/0.45)]">
			Human &amp; machine identity, unified.
		</p>
	</div>

	<!-- form panel -->
	<div class="flex items-center justify-center p-6 sm:p-12">
		<div class="w-full max-w-sm space-y-8">
			<div class="space-y-2 lg:hidden">
				<div class="flex items-center gap-2 font-display text-xl leading-none display-type">
					<LogoMark class="size-7" accent="var(--brand)" /> uprox
				</div>
			</div>

			<div class="space-y-2">
				<h2 class="font-display text-3xl display-type">{title}</h2>
				<p class="text-sm text-muted-foreground">{@render description()}</p>
			</div>

			{@render children()}
		</div>
	</div>
</div>
