<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { can } from '#lib/permissions.ts';
	import {
		NULL_VALUE,
		OTHERS_KEY,
		valueLabel,
		type UsageDimension
	} from '#lib/features/usage/group.ts';

	let { dim, value, label }: { dim: UsageDimension; value: string; label: string } = $props();

	const name = $derived(valueLabel(dim, value, label));
	const real = $derived(value !== NULL_VALUE && value !== OTHERS_KEY);
	const href = $derived.by(() => {
		// A row without its name is one whose entity is gone: the key stands in for the label.
		if (!real || label === value) return null;
		if (dim === 'team') return resolve('/app/teams/[id]', { id: value });
		if (dim === 'project') return resolve('/app/projects/[id]', { id: value });
		if (dim === 'token') return resolve('/app/tokens/[id]', { id: value });
		if (dim === 'connection' && can(page.data.bindings ?? [], 'connections.write')) {
			return resolve('/app/connections');
		}
		return null;
	});
</script>

{#if href}
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
	<a {href} class="min-w-0 truncate font-medium underline-offset-4 hover:underline" title={name}>
		{name}
	</a>
{:else}
	<span class="min-w-0 truncate font-medium" title={name}>{name}</span>
{/if}
