<script lang="ts">
	let { title, description }: { title: string; description: string } = $props();
</script>

<header class="space-y-1">
	<h2 class="text-base font-semibold tracking-tight">{title}</h2>
	<p class="text-[13px] text-muted-foreground">{description}</p>
</header>
