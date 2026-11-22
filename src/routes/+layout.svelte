<script lang="ts">
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import faviconIco from '#lib/assets/favicon.ico';
	import { ModeWatcher } from 'mode-watcher';

	let { children } = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} type="image/svg+xml" />
	<link rel="icon" href={faviconIco} sizes="any" />
	<title>Uprox</title>
</svelte:head>
<ModeWatcher />
{@render children()}
