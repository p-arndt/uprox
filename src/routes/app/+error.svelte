<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { page } from '$app/state';
	import ErrorView from '#lib/features/shell/error-view.svelte';
</script>

<svelte:head>
	<title>{page.status === 404 ? m.components_not_found() : m.components_error()} · uprox</title>
</svelte:head>

<ErrorView status={page.status} pathname={page.url.pathname} />
