<script lang="ts">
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
	<nav aria-label="Pages" class="mt-3 flex items-center justify-end gap-2">
		<p class="mr-2 text-muted-foreground tabular-nums">Page {page} of {pageCount}</p>
		<Button variant="outline" size="sm" href={href(page - 1)} disabled={page <= 1}>Previous</Button>
		<Button variant="outline" size="sm" href={href(page + 1)} disabled={page >= pageCount}>
			Next
		</Button>
	</nav>
{/if}
