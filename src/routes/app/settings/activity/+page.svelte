<script lang="ts">
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import EmptyState from '#lib/components/layout/empty-state.svelte';
	import { formatDateTime, relativeTime } from '#lib/format.ts';
	import History from '@lucide/svelte/icons/history';
	import SectionTitle from '../section-title.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<div class="space-y-6">
	<SectionTitle
		title="Activity"
		description="The admin trail: tokens, projects, templates, pricing and providers. Gateway requests are on the Requests page."
	/>

	{#if data.entries.length === 0 && data.page === 1}
		<EmptyState icon={History} title="No activity yet" description="Admin changes show up here." />
	{:else}
		<div class="data-table">
			<div class="overflow-x-auto">
				<Table.Root>
					<Table.Header>
						<Table.Row class="hover:bg-transparent">
							<Table.Head>Actor</Table.Head>
							<Table.Head>Action</Table.Head>
							<Table.Head>Target</Table.Head>
							<Table.Head class="text-right">When</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each data.entries as entry (entry.id)}
							<Table.Row>
								<Table.Cell>
									{#if entry.actor}
										<div class="font-medium">{entry.actor.name}</div>
										{#if entry.actor.email}
											<div class="text-xs text-muted-foreground">{entry.actor.email}</div>
										{/if}
									{:else}
										<span class="text-muted-foreground">System</span>
									{/if}
								</Table.Cell>
								<Table.Cell class="font-medium">{entry.label}</Table.Cell>
								<Table.Cell class="max-w-[320px] truncate">{entry.target}</Table.Cell>
								<Table.Cell class="text-right mono-data text-muted-foreground">
									<time
										datetime={entry.createdAt.toISOString()}
										title={formatDateTime(entry.createdAt)}
									>
										{relativeTime(entry.createdAt)}
									</time>
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
		</div>

		<div class="flex items-center justify-between gap-3">
			<p class="mono-data text-xs text-muted-foreground">Page {data.page}</p>
			<div class="flex items-center gap-2">
				{#if data.page > 1}
					<Button variant="outline" size="sm" href="?page={data.page - 1}">Newer</Button>
				{/if}
				{#if data.hasNext}
					<Button variant="outline" size="sm" href="?page={data.page + 1}">Older</Button>
				{/if}
			</div>
		</div>
	{/if}
</div>
