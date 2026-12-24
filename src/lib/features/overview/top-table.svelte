<script lang="ts">
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import Count from '$lib/components/data/count.svelte';
	import Money from '$lib/components/data/money.svelte';
	import type { TopRow } from './overview.server';

	// Three short columns that fit next to each other at any width, so unlike DataTable
	// this one never stacks its rows.
	let {
		caption,
		label,
		rows,
		href,
		mono = false,
		loading = false
	}: {
		caption: string;
		/** of the first column */
		label: string;
		rows: TopRow[];
		/** a resolved path */
		href: (row: TopRow) => string;
		mono?: boolean;
		loading?: boolean;
	} = $props();

	const HEAD = 'h-9 font-normal text-muted-foreground';
	const PLACEHOLDERS = 5;
</script>

{#if !loading && rows.length === 0}
	<p class="text-muted-foreground">No requests this month.</p>
{:else}
	<table class="w-full table-fixed" aria-busy={loading}>
		<caption class="sr-only">{caption}</caption>
		<thead>
			<tr class="border-b">
				<th scope="col" class="{HEAD} text-left">{label}</th>
				<th scope="col" class="{HEAD} w-20 text-right sm:w-24">Requests</th>
				<th scope="col" class="{HEAD} w-20 text-right sm:w-28">Spend</th>
			</tr>
		</thead>
		<tbody>
			{#if loading}
				{#each { length: PLACEHOLDERS }, i (i)}
					<tr class="h-11 border-b"><td colspan="3"><Skeleton class="h-2.5 w-3/5" /></td></tr>
				{/each}
			{/if}
			{#each rows as row (row.key)}
				<tr class="group/row relative z-0 h-11 border-b">
					<td
						class="pr-4 before:absolute before:-inset-x-3 before:inset-y-0 before:-z-10 before:rounded-lg group-hover/row:before:bg-muted"
					>
						<!-- eslint-disable svelte/no-navigation-without-resolve -- callers pass resolved paths -->
						<a
							href={href(row)}
							title={row.label}
							class="block truncate after:absolute after:inset-0 {mono
								? 'font-mono'
								: 'font-medium'}"
						>
							{row.label}
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					</td>
					<td class="text-right"><Count value={row.requests} /></td>
					<td class="text-right"><Money value={row.costUsd} digits={2} /></td>
				</tr>
			{/each}
		</tbody>
	</table>
{/if}
