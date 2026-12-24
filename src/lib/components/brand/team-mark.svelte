<script lang="ts">
	import type { ProjectColour } from './project-colours';
	import ProjectMark from './project-mark.svelte';

	// A team is what it holds, so its mark is a tile with the marks of its projects.
	let {
		projects,
		colours,
		class: className = 'size-11'
	}: {
		/** names */
		projects: readonly string[];
		colours?: Map<string, ProjectColour>;
		class?: string;
	} = $props();

	const shown = $derived([...projects].sort().slice(0, 4));
</script>

<span
	class="relative shrink-0 rounded-[24%] ring-1 ring-foreground/10 ring-inset {shown.length
		? 'bg-muted'
		: ''} {className}"
	aria-hidden="true"
>
	<span class="absolute inset-[16%] flex flex-wrap place-content-center gap-[6%]">
		{#each shown as name (name)}
			<ProjectMark
				{name}
				colour={colours?.get(name)}
				class={shown.length > 1 ? 'size-[47%]' : 'size-[80%]'}
			/>
		{/each}
	</span>
</span>
