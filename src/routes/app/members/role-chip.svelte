<script lang="ts">
	import { roleVariant } from './member-roles';

	// A soft pill for a stored role; the editable select replaces it where the
	// viewer may change the role.

	let { role }: { role: string } = $props();

	const chipClass = {
		default: 'bg-brand-soft text-brand-ink',
		secondary: 'bg-muted text-foreground',
		outline: 'border text-muted-foreground'
	} as const;
</script>

<span
	class="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium {chipClass[
		roleVariant(role)
	]}"
>
	{role}
</span>
