<script lang="ts">
	import { getLocalTimeZone, parseDate, today, type DateValue } from '@internationalized/date';
	import { m } from '#lib/paraglide/messages.js';
	import FormField from '#lib/components/form/form-field.svelte';
	import SelectField from '#lib/components/form/select-field.svelte';
	import type { SelectOption } from '#lib/components/form/form-options.ts';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Calendar } from '#lib/components/ui/calendar/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import CalendarIcon from '@lucide/svelte/icons/calendar';
	import { expiryOptions, formatDay } from './token-form';

	let {
		value = $bindable(),
		day = $bindable(),
		options = expiryOptions(),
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
	<FormField label={m.tokens_label_expires()} error={value === 'date' ? undefined : error}>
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
							aria-label={day
								? m.tokens_expiry_date_aria({ day: formatDay(day) })
								: m.tokens_expiry_choose_aria()}
							aria-invalid={error ? true : undefined}
							aria-describedby="{uid}-day"
						>
							<CalendarIcon class="text-muted-foreground" aria-hidden="true" />
							{day ? formatDay(day) : m.tokens_choose_date()}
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
						calendarLabel={m.tokens_expiry_date_label()}
						initialFocus
					/>
				</Popover.Content>
			</Popover.Root>
			<p id="{uid}-day" class={error ? 'text-alarm' : 'text-muted-foreground'}>
				{error ?? m.tokens_expiry_end_of_day()}
			</p>
		</div>
	{/if}
</div>
