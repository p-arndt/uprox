<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import * as InputGroup from '#lib/components/ui/input-group/index.js';

	let {
		id,
		name,
		label,
		value = $bindable(),
		prefix,
		suffix,
		decimal = false,
		clearable = true,
		error,
		describedby,
		onblur
	}: {
		id: string;
		name?: string;
		/** names the "Clear" button, and the field when nothing else does */
		label: string;
		value: string;
		prefix?: string;
		suffix?: string;
		decimal?: boolean;
		clearable?: boolean;
		error?: string;
		describedby?: string;
		onblur?: () => void;
	} = $props();

	let input = $state<HTMLInputElement | null>(null);
</script>

<div class="flex flex-wrap items-center gap-2">
	<InputGroup.Root class="w-48">
		{#if prefix}<InputGroup.Addon class="pl-3">{prefix}</InputGroup.Addon>{/if}
		<InputGroup.Input
			{id}
			{name}
			bind:ref={input}
			bind:value
			{onblur}
			inputmode={decimal ? 'decimal' : 'numeric'}
			autocomplete="off"
			aria-invalid={error ? true : undefined}
			aria-describedby={[error && `${id}-error`, describedby].filter(Boolean).join(' ') ||
				undefined}
			class="text-right tabular-nums"
		/>
		{#if suffix}<InputGroup.Addon align="inline-end" class="pr-3">{suffix}</InputGroup.Addon>{/if}
	</InputGroup.Root>
	{#if clearable && value}
		<Button
			variant="ghost"
			size="sm"
			aria-label="Clear {label.toLowerCase()}"
			onclick={() => {
				value = '';
				input?.focus();
			}}
		>
			Clear
		</Button>
	{/if}
</div>
{#if error}<p id="{id}-error" class="text-alarm">{error}</p>{/if}
