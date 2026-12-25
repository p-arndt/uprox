<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { Button } from '#lib/components/ui/button/index.js';

	let {
		page,
		pageCount,
		href
	}: {
		/** 1-based */
		page: number;
		pageCount: number;
		href: (page: number) => string;
	} = $props();
</script>

{#if pageCount > 1}
	<nav aria-label={m.pagination_label()} class="mt-3 flex items-center justify-end gap-2">
		<p class="mr-2 text-muted-foreground tabular-nums">{m.pagination_page({ page, pageCount })}</p>
		<Button variant="outline" size="sm" href={href(page - 1)} disabled={page <= 1}>
			{m.pagination_previous()}
		</Button>
		<Button variant="outline" size="sm" href={href(page + 1)} disabled={page >= pageCount}>
			{m.pagination_next()}
		</Button>
	</nav>
{/if}
