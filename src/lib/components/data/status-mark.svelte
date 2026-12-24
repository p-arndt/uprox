<script lang="ts" module>
	export type Status = 'normal' | 'attention' | 'alarm' | 'off' | 'pending' | 'info';
</script>

<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import CircleDashed from '@lucide/svelte/icons/circle-dashed';
	import CircleSlash from '@lucide/svelte/icons/circle-slash';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import Info from '@lucide/svelte/icons/info';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';

	let { status, label }: { status: Status; label: string } = $props();

	const MARKS = {
		normal: { icon: Check, tone: 'text-good' },
		attention: { icon: TriangleAlert, tone: 'text-attention-ink' },
		alarm: { icon: CircleX, tone: 'text-alarm' },
		off: { icon: CircleSlash, tone: 'text-muted-foreground' },
		pending: { icon: CircleDashed, tone: 'text-muted-foreground' },
		info: { icon: Info, tone: 'text-muted-foreground' }
	} as const;
	const mark = $derived(MARKS[status]);
</script>

<!-- Shape first, colour second: each state is readable in greyscale. -->
<span class="inline-flex min-w-0 items-baseline gap-1.5">
	<mark.icon class="size-3.5 shrink-0 translate-y-[0.15em] {mark.tone}" aria-hidden="true" />
	<span class="min-w-0">{label}</span>
</span>
