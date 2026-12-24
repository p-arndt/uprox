<script lang="ts">
	import { getLocalTimeZone, parseDate, today, type DateValue } from '@internationalized/date';
	import FormField from '#lib/components/form/form-field.svelte';
	import SelectField from '#lib/components/form/select-field.svelte';
	import type { SelectOption } from '#lib/components/form/form-options.ts';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Calendar } from '#lib/components/ui/calendar/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import CalendarIcon from '@lucide/svelte/icons/calendar';
	import { EXPIRY_OPTIONS, formatDay } from './token-form';

	let {
		value = $bindable(),
		day = $bindable(),
		options = EXPIRY_OPTIONS,
		error
	}: {
		value: string;
		/** YYYY-MM-DD */
		day: string;
		options?: SelectOption[];
		error?: string;
	} = $props();

	let open = $state(false);
	const uid = $props.id();
	const chosen = $derived<DateValue | undefined>(day ? parseDate(day) : undefined);
	const tomorrow = today(getLocalTimeZone()).add({ days: 1 });
</script>

<div class="grid gap-3">
	<FormField label="Expires" error={value === 'date' ? undefined : error}>
		{#snippet children(control)}
			<SelectField {...control} name="expires" bind:value {options} />
		{/snippet}
	</FormField>
	{#if value === 'date'}
		<input type="hidden" name="expiresOn" value={day} />
		<div class="grid gap-1.5">
			<Popover.Root bind:open>
				<Popover.Trigger>
					{#snippet child({ props })}
						<Button
							{...props}
							variant="outline"
							class="justify-start border-edge font-normal"
							aria-label={day ? `Expiry date, ${formatDay(day)}` : 'Choose the expiry date'}
							aria-invalid={error ? true : undefined}
							aria-describedby="{uid}-day"
						>
							<CalendarIcon class="text-muted-foreground" aria-hidden="true" />
							{day ? formatDay(day) : 'Choose a date'}
						</Button>
					{/snippet}
				</Popover.Trigger>
				<Popover.Content align="start" class="w-auto p-0">
					<Calendar
						type="single"
						bind:value={
							() => chosen,
							(next) => {
								day = next ? next.toString() : '';
								if (next) open = false;
							}
						}
						minValue={tomorrow}
						calendarLabel="Expiry date"
						initialFocus
					/>
				</Popover.Content>
			</Popover.Root>
			<p id="{uid}-day" class={error ? 'text-alarm' : 'text-muted-foreground'}>
				{error ?? 'The token works until the end of that day, UTC.'}
			</p>
		</div>
	{/if}
</div>
