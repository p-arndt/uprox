<script lang="ts">
	import ModelMark from '#lib/components/brand/model-mark.svelte';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { requirementText, type ProviderInfo } from './connections';

	let {
		providers,
		onselect
	}: {
		providers: readonly ProviderInfo[];
		/** called with the provider's id */
		onselect: (provider: string) => void;
	} = $props();
</script>

<ul class="border-y">
	{#each providers as provider (provider.id)}
		<li class="border-b last:border-b-0">
			<button
				type="button"
				class="flex min-h-11 w-full items-center gap-4 px-2 text-left hover:bg-muted"
				onclick={() => onselect(provider.id)}
			>
				<span class="flex min-w-0 flex-1 items-center gap-2.5">
					<ModelMark model={provider.id} class="size-5 rounded-md" />
					<span class="font-medium">{provider.label}</span>
				</span>
				<span class="text-muted-foreground max-sm:hidden">{requirementText(provider)}</span>
				<ChevronRight class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
			</button>
		</li>
	{/each}
</ul>
