<script lang="ts">
	import Mark from './mark.svelte';

	let { class: className = '' }: { class?: string } = $props();
</script>

<span
	class="inline-flex items-center gap-2 text-lg leading-none font-semibold tracking-tight {className}"
>
	<Mark />
	uprox
</span>
