<script lang="ts">
	import './layout.css';
	// Loaded with the page instead of after the stylesheet, so text does not reflow.
	import font from '@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2?url';
	import { Toaster } from '#lib/components/ui/sonner/index.js';
	import { ModeWatcher } from 'mode-watcher';
	import { onMount } from 'svelte';

	let { children } = $props();

	// Whether focus is moved by Tab or by the pointer, for the focus mark in layout.css.
	const byPointer = (pointer: boolean) =>
		document.documentElement.toggleAttribute('data-pointer', pointer);
	onMount(() => void byPointer(true));
</script>

<svelte:head>
	<link rel="preload" href={font} as="font" type="font/woff2" crossorigin="anonymous" />
	<title>uprox</title>
</svelte:head>

<svelte:window
	onpointerdowncapture={() => byPointer(true)}
	onkeydowncapture={(event) => event.key === 'Tab' && byPointer(false)}
/>
<ModeWatcher themeColors={{ light: '#f3f5f7', dark: '#0f1114' }} />
<Toaster position="bottom-right" />
{@render children()}
