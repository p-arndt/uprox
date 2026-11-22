<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { relativeTime } from '#lib/format.ts';
	import { cn } from '#lib/utils.js';
	import Bell from '@lucide/svelte/icons/bell';
	import type { Inbox, InboxItem } from '#lib/server/notifications/inbox.ts';

	// The inbox is polled: a minute is fresh enough for alerts, and each navigation
	// refreshes it, so the badge also catches up right after a page changes state.
	const POLL_MS = 60_000;

	let inbox = $state<Inbox>({ unread: 0, items: [] });
	let open = $state(false);
	let failed = $state(false);

	async function load() {
		try {
			const response = await fetch('/api/notifications', {
				headers: { accept: 'application/json' }
			});
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			inbox = (await response.json()) as Inbox;
			failed = false;
		} catch {
			// a missed poll is not worth a message; the badge keeps its last count
			failed = true;
		}
	}

	async function markRead(body: { all: true } | { ids: string[] }) {
		await fetch('/api/notifications/read', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body)
		});
		await load();
	}

	function openItem(item: InboxItem) {
		open = false;
		if (!item.read) void markRead({ ids: [item.id] });
	}

	// Runs on mount and on every navigation.
	$effect(() => {
		void page.url.pathname;
		void load();
	});

	onMount(() => {
		const timer = setInterval(load, POLL_MS);
		return () => clearInterval(timer);
	});

	const badge = $derived(inbox.unread > 9 ? '9+' : String(inbox.unread));
	const dotClass = (level: string) =>
		level === 'danger'
			? 'bg-red-500'
			: level === 'warn'
				? 'bg-amber-500'
				: 'bg-muted-foreground/50';
</script>

<Popover.Root bind:open>
	<Popover.Trigger
		class="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] border bg-card text-muted-foreground shadow-[0_1px_2px_oklch(0.22_0.012_60/5%)] transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring dark:shadow-none"
		aria-label={inbox.unread > 0 ? `Notifications, ${inbox.unread} unread` : 'Notifications'}
	>
		<Bell class="size-4" />
		{#if inbox.unread > 0}
			<span
				data-testid="notification-badge"
				class="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 mono-data text-[10px] leading-none font-medium text-white"
				>{badge}</span
			>
		{/if}
	</Popover.Trigger>

	<Popover.Content class="w-[360px] max-w-[calc(100vw-2rem)] p-0" align="end" sideOffset={8}>
		<div class="flex items-center justify-between gap-3 border-b px-4 py-3">
			<h2 class="text-sm font-medium">Notifications</h2>
			<Button
				type="button"
				variant="ghost"
				size="sm"
				disabled={inbox.unread === 0}
				onclick={() => markRead({ all: true })}>Mark all read</Button
			>
		</div>

		{#if inbox.items.length === 0}
			<p class="px-4 py-8 text-center text-sm text-muted-foreground">
				{failed ? 'Could not load notifications.' : 'Nothing to report.'}
			</p>
		{:else}
			<ul class="max-h-[420px] divide-y overflow-y-auto">
				{#each inbox.items as item (item.id)}
					<li>
						{#snippet body()}
							<span class={cn('mt-1.5 size-2 shrink-0 rounded-full', dotClass(item.level))}></span>
							<span class="min-w-0 flex-1">
								<span class={cn('block truncate text-sm', !item.read && 'font-medium')}>
									{item.title}
								</span>
								{#if item.body}
									<span class="block truncate text-xs text-muted-foreground">{item.body}</span>
								{/if}
							</span>
							<time
								class="shrink-0 mono-data text-[11px] text-muted-foreground"
								datetime={item.createdAt}>{relativeTime(item.createdAt)}</time
							>
						{/snippet}
						{#if item.href}
							<a
								href={item.href}
								onclick={() => openItem(item)}
								class="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-foreground/[0.04]"
								>{@render body()}</a
							>
						{:else}
							<div class="flex items-start gap-3 px-4 py-3">{@render body()}</div>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</Popover.Content>
</Popover.Root>
