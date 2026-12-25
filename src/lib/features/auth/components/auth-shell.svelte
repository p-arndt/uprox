<script lang="ts">
	import type { Snippet } from 'svelte';
	import Languages from '@lucide/svelte/icons/languages';
	import Pause from '@lucide/svelte/icons/pause';
	import Play from '@lucide/svelte/icons/play';
	import LanguageItems from '#lib/components/shell/language-items.svelte';
	import Wordmark from '#lib/components/brand/wordmark.svelte';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { LANGUAGES } from '#lib/i18n.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import GatewayRoutes from './gateway-routes.svelte';

	// The frame of the console with one sheet in its middle. The sheet stands where the gateway
	// stands, between the projects and the providers.
	let {
		title,
		description,
		still = false,
		children
	}: {
		title: string;
		description?: string | Snippet;
		/** no traffic, for a page that reports a failure */
		still?: boolean;
		children: Snippet;
	} = $props();

	let paused = $state(false);
</script>

<div
	class="grid min-h-dvh items-stretch overflow-x-clip bg-sidebar lg:grid-cols-[minmax(0,1fr)_26rem_minmax(0,1fr)]"
	data-auth-stage
>
	<GatewayRoutes side="in" {still} {paused} />
	<main class="z-10 flex items-center justify-center p-2 sm:p-6 lg:px-0 lg:py-10">
		<div
			class="card flex w-full max-w-[26rem] flex-col gap-7 rounded-xl bg-background px-5 py-8 shadow-xl ring-1 shadow-black/5 ring-foreground/8 max-sm:min-h-[calc(100dvh-1rem)] max-sm:pt-12 sm:px-9 sm:py-10 dark:shadow-black/40"
		>
			<div class="flex items-center justify-between gap-4">
				<Wordmark class="h-6" />
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<Button
								{...props}
								variant="ghost"
								size="sm"
								class="text-muted-foreground"
								aria-label={m.auth_language_button({ language: LANGUAGES[getLocale()] })}
							>
								<Languages />
								{LANGUAGES[getLocale()]}
							</Button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content align="end">
						<LanguageItems />
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			</div>
			<div>
				<h1 class="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
				{#if description}
					<p class="mt-1 text-muted-foreground">
						{#if typeof description === 'string'}{description}{:else}{@render description()}{/if}
					</p>
				{/if}
			</div>
			{@render children()}
		</div>
	</main>
	<GatewayRoutes side="out" {still} {paused} />
	{#if !still}
		<!-- Motion that never ends needs a way to stop it (WCAG 2.2.2). -->
		<Button
			variant="ghost"
			size="icon-sm"
			class="fixed right-4 bottom-4 text-muted-foreground motion-reduce:hidden max-lg:hidden"
			aria-label={paused ? m.auth_animation_play() : m.auth_animation_pause()}
			onclick={() => (paused = !paused)}
		>
			{#if paused}<Play />{:else}<Pause />{/if}
		</Button>
	{/if}
</div>

<style>
	.card {
		animation: arrive 0.45s cubic-bezier(0.2, 0.8, 0.2, 1) both;
	}
	@keyframes arrive {
		from {
			opacity: 0;
			translate: 0 0.75rem;
		}
	}
</style>
