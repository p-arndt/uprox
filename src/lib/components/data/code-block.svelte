<script lang="ts" module>
	export interface CodeSample {
		/** tab name, e.g. "Python"; must be unique within the block */
		label: string;
		code: string;
	}
</script>

<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import CopyButton from './copy-button.svelte';

	let {
		samples,
		selected = $bindable()
	}: {
		/** one sample shows its name; several become tabs */
		samples: CodeSample[];
		/** label of the open tab; bind it to keep several blocks on the same language */
		selected?: string;
	} = $props();

	const current = $derived(samples.find((s) => s.label === selected) ?? samples[0]);
</script>

{#snippet code(sample: CodeSample)}
	<!-- Focusable, so keyboard users can scroll it. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<pre tabindex="0" class="overflow-x-auto px-4 py-3 leading-5 whitespace-pre"><code
			>{sample.code}</code
		></pre>
{/snippet}

{#if current}
	<div class="min-w-0 rounded-lg border bg-raised">
		<Tabs.Root
			value={current.label}
			onValueChange={(value) => (selected = value)}
			class="block min-w-0"
		>
			<div class="flex items-center justify-between gap-2 border-b pr-1">
				{#if samples.length > 1}
					<Tabs.List variant="line" class="h-10! min-w-0 justify-start overflow-x-auto p-0 px-2">
						{#each samples as sample (sample.label)}
							<Tabs.Trigger
								value={sample.label}
								class="h-10 flex-none rounded-none px-2 group-data-[orientation=horizontal]/tabs:after:bottom-0"
							>
								{sample.label}
							</Tabs.Trigger>
						{/each}
					</Tabs.List>
				{:else}
					<p class="px-4 py-2 text-muted-foreground">{current.label}</p>
				{/if}
				<CopyButton text={current.code} label={m.code_block_copy({ label: current.label })} />
			</div>
			{#if samples.length > 1}
				{#each samples as sample (sample.label)}
					<Tabs.Content value={sample.label}>{@render code(sample)}</Tabs.Content>
				{/each}
			{:else}
				{@render code(current)}
			{/if}
		</Tabs.Root>
	</div>
{/if}
