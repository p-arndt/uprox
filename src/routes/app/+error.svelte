<script lang="ts">
	import { page } from '$app/state';
	import ErrorView from '$lib/features/shell/error-view.svelte';
</script>

<svelte:head>
	<title>{page.status === 404 ? 'Not found' : 'Error'} · uprox</title>
</svelte:head>

<ErrorView status={page.status} pathname={page.url.pathname} />
