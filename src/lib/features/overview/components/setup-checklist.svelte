<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import { Button } from '#lib/components/ui/button/index.js';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Check from '@lucide/svelte/icons/check';

	let {
		stats,
		admin,
		sandboxDays,
		hasSandbox
	}: {
		stats: { projects: number; providers: number; activeTokens: number; requests: number };
		/** members cannot add provider keys or projects, so those steps are not theirs */
		admin: boolean;
		/** set when members may test in their sandbox; undefined when sandboxes are off */
		sandboxDays?: number;
		/** whether the member's sandbox exists yet, i.e. they have opened it */
		hasSandbox: boolean;
	} = $props();

	type Step = {
		done: boolean;
		title: string;
		desc: string;
		/** the next action; steps a member cannot take themselves have none */
		action?: { href: ResolvedPathname; label: string };
		/** shown under the step, when the step is the request itself */
		snippet?: string;
	};

	const sandboxOn = $derived(sandboxDays !== undefined);
	const sandboxHref = resolve('app/tokens') + '?project=sandbox';

	// A token authenticates the first request, so the first request is the last step.
	const requestStep = $derived<Step>({
		done: stats.requests > 0,
		title: 'Send your first request',
		desc: 'Call the gateway with a token from this instance. This list ticks itself once traffic arrives.',
		snippet: `curl ${page.url.origin}/v1/chat/completions \\
  -H "Authorization: Bearer $UPROX_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"gpt-5.4-mini","messages":[{"role":"user","content":"Hello"}]}'`
	});

	const steps = $derived<Step[]>(
		admin
			? [
					{
						done: stats.providers > 0,
						title: 'Connect a provider',
						desc: 'Add an upstream API key for OpenAI, Anthropic or another provider.',
						action: { href: resolve('app/providers'), label: 'Add key' }
					},
					{
						done: stats.projects > 0,
						title: 'Create a project',
						desc: 'Group tokens by app or workload, with shared limits and budgets.',
						action: { href: resolve('app/projects'), label: 'New project' }
					},
					{
						done: stats.activeTokens > 0,
						title: 'Issue a token',
						desc: 'Your app authenticates to the gateway with it. Set its limits and budget.',
						action: { href: resolve('app/tokens'), label: 'New token' }
					},
					requestStep
				]
			: sandboxOn
				? [
						{
							done: hasSandbox,
							title: 'Open your sandbox',
							desc: `Your sandbox is a personal project for testing. Its tokens expire after ${sandboxDays} days.`,
							action: { href: sandboxHref as ResolvedPathname, label: 'Open sandbox' }
						},
						{
							done: stats.activeTokens > 0,
							title: 'Issue a test token',
							desc: 'Create a token in your sandbox. Promote it into a project later.',
							action: { href: sandboxHref as ResolvedPathname, label: 'New test token' }
						},
						requestStep
					]
				: [
						{
							done: stats.activeTokens > 0,
							title: 'Get a token from an admin',
							desc: 'Ask an org admin to issue a token for your project.'
						},
						requestStep
					]
	);
	const completed = $derived(steps.filter((s) => s.done).length);
	const firstIncomplete = $derived(steps.findIndex((s) => !s.done));
</script>

<section class="flex flex-col gap-5 tile p-5" aria-labelledby="setup-title">
	<header class="flex flex-col gap-3">
		<div class="flex items-center justify-between gap-3">
			<h2 id="setup-title" class="font-display text-2xl display-type">Get started</h2>
			<span class="mono-data text-muted-foreground" id="setup-progress-label">
				{completed} of {steps.length} done
			</span>
		</div>
		<div
			class="h-1.5 overflow-hidden rounded-full bg-muted"
			role="progressbar"
			aria-labelledby="setup-progress-label"
			aria-valuemin={0}
			aria-valuemax={steps.length}
			aria-valuenow={completed}
		>
			<div
				class="h-full rounded-full bg-brand-strong transition-all duration-500"
				style="width: {(completed / steps.length) * 100}%"
			></div>
		</div>
	</header>

	<ol class="flex flex-col gap-2">
		{#each steps as s, i (s.title)}
			{@const current = i === firstIncomplete}
			<li
				class="flex flex-col gap-3 rounded-xl border p-3 transition-colors sm:flex-row sm:items-center {s.done
					? 'border-transparent bg-muted/50'
					: current
						? 'border-brand-strong/50 bg-brand-soft/40'
						: ''}"
			>
				<div class="flex min-w-0 flex-1 items-start gap-3">
					{#if s.done}
						<span
							class="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-strong text-brand-foreground"
						>
							<Check class="size-4" />
							<span class="sr-only">Done:</span>
						</span>
					{:else}
						<span
							class="flex size-7 shrink-0 items-center justify-center rounded-full border mono-data {current
								? 'border-brand-strong text-brand-ink'
								: 'text-muted-foreground'}"
						>
							{i + 1}
						</span>
					{/if}
					<div class="min-w-0 flex-1 space-y-1">
						<p class="text-sm font-medium {s.done ? 'text-muted-foreground line-through' : ''}">
							{s.title}
						</p>
						<p class="text-xs text-muted-foreground">{s.desc}</p>
						{#if s.snippet && !s.done}
							<pre
								class="mt-2 overflow-x-auto rounded-lg border bg-background p-3 mono-data text-xs whitespace-pre">{s.snippet}</pre>
						{/if}
					</div>
				</div>
				{#if s.action && !s.done}
					<Button href={s.action.href} size="sm" variant={current ? 'default' : 'outline'}>
						{s.action.label}
						<ArrowRight class="size-4" />
					</Button>
				{/if}
			</li>
		{/each}
	</ol>

	{#if completed === steps.length}
		<Button href={resolve('app/usage')} variant="outline" class="self-start"
			>Open cost analysis <ArrowRight class="size-4" /></Button
		>
	{:else}
		<p class="flex items-center gap-2 text-xs text-muted-foreground">
			<span class="dot-pulse relative size-1.5 rounded-full bg-brand-strong"></span>
			Waiting for the first request…
		</p>
	{/if}
</section>
