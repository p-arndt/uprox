<script lang="ts">
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import SkeletonLines from '#lib/components/data/skeleton-lines.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import LimitsInEffect from '#lib/features/limits/limits-in-effect.svelte';
	import type { ProjectLimitsAnswer } from '#lib/features/projects/projects.ts';

	// What a new token would get, for people who may create one but not limit it.
	let { projectId, teamId }: { projectId: string; teamId: string } = $props();

	let attempt = $state(0);

	async function load(id: string, signal: AbortSignal): Promise<ProjectLimitsAnswer> {
		const res = await fetch(resolve('/app/projects/[id]/limits', { id }), { signal });
		if (!res.ok) throw new Error(`status ${res.status}`);
		return (await res.json()) as ProjectLimitsAnswer;
	}

	let answer = $state.raw<ProjectLimitsAnswer | null>(null);
	let failed = $state(false);

	$effect(() => {
		void attempt;
		const abort = new AbortController();
		answer = null;
		failed = false;
		load(projectId, abort.signal).then(
			(value) => (answer = value),
			() => {
				if (!abort.signal.aborted) failed = true;
			}
		);
		return () => abort.abort();
	});
</script>

{#if answer}
	<LimitsInEffect
		result={answer.result}
		connections={answer.connections}
		subject="project"
		scope={{ type: 'project', projectId, teamId }}
	/>
{:else if failed}
	<div role="status" class="flex flex-wrap items-center gap-3">
		<p>{m.tokens_limits_load_failed()}</p>
		<Button variant="outline" size="sm" class="border-edge" onclick={() => attempt++}>
			{m.tokens_try_again()}
		</Button>
	</div>
{:else}
	<SkeletonLines lines={4} />
{/if}
