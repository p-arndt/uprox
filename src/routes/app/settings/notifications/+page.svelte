<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import SelectField from '#lib/components/form/select-field.svelte';
	import {
		cellName,
		EMAIL_CHANNEL,
		WEBHOOK_PRESET_LABELS
	} from '#lib/features/notifications/kinds.ts';
	import SettingsSection from '../settings-section.svelte';
	import SettingsGroup from '../settings-group.svelte';
	import SettingsRow from '../settings-row.svelte';
	import SectionTitle from '../section-title.svelte';
	import { settingsDraft } from '../settings-draft.svelte.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	// One switch per (event, channel). The in-app column is always on, so it is not a field.
	const draft = settingsDraft(() => ({ ...data.matrix }));

	const columns = $derived([
		{ key: EMAIL_CHANNEL, label: 'Email' },
		...data.channels.map((c) => ({ key: c.id, label: c.name }))
	]);

	const presetOptions = $derived(
		data.presets.map((preset) => ({ value: preset, label: WEBHOOK_PRESET_LABELS[preset] }))
	);
	// The first preset is the initial choice; later changes come from the user, not from data.
	let preset = $state(untrack(() => data.presets[0] ?? ''));

	let pendingDelete = $state<string | null>(null);
</script>

<div class="space-y-8">
	<SectionTitle
		title="Notifications"
		description="What gets announced, and where. The bell in the top bar always shows everything you are sent."
	/>

	<SettingsSection {draft}>
		<SettingsGroup
			title="Event matrix"
			footer="Org admins receive every event. Team admins receive their team's events, and members receive the events about their own tokens and sandbox. Turning a channel on here sends that event there too."
		>
			<div class="data-table">
				<div class="overflow-x-auto">
					<Table.Root>
						<Table.Header>
							<Table.Row class="hover:bg-transparent">
								<Table.Head>Event</Table.Head>
								<Table.Head class="text-center">In-app</Table.Head>
								{#each columns as column (column.key)}
									<Table.Head class="text-center">{column.label}</Table.Head>
								{/each}
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each data.kinds as kind (kind.id)}
								<Table.Row>
									<Table.Cell>
										<div class="font-medium">{kind.label}</div>
										<div class="text-xs text-muted-foreground">{kind.description}</div>
									</Table.Cell>
									<Table.Cell class="text-center">
										<Switch checked disabled aria-label="{kind.label} in the inbox" />
									</Table.Cell>
									{#each columns as column (column.key)}
										{@const name = cellName(kind.id, column.key)}
										<Table.Cell class="text-center">
											<input type="hidden" {name} value={String(draft.values[name])} />
											<Switch
												bind:checked={draft.values[name]}
												aria-label="{kind.label} to {column.label}"
											/>
										</Table.Cell>
									{/each}
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
				</div>
			</div>
		</SettingsGroup>
	</SettingsSection>

	<SettingsGroup
		title="Webhooks"
		footer="Post events to Slack, Microsoft Teams, Discord or any endpoint that accepts JSON. The URL is stored encrypted and is not shown again after you save it."
	>
		{#if data.channels.length > 0}
			{#each data.channels as channel (channel.id)}
				<SettingsRow
					label={channel.name}
					description="{WEBHOOK_PRESET_LABELS[channel.preset]} · {channel.urlHost}"
				>
					<div class="flex items-center gap-2">
						<form
							method="post"
							action="?/test"
							use:enhance={() => {
								return async ({ result, update }) => {
									await update({ reset: false });
									if (result.type === 'success') toast.success(String(result.data?.message));
									else if (result.type === 'failure') toast.error(String(result.data?.message));
								};
							}}
						>
							<input type="hidden" name="channelKey" value={channel.id} />
							<Button type="submit" variant="outline" size="sm">Send test</Button>
						</form>
						{#if pendingDelete === channel.id}
							<form
								method="post"
								action="?/deleteChannel"
								use:enhance={() => {
									return async ({ result, update }) => {
										pendingDelete = null;
										await update();
										if (result.type === 'success') toast.success('Webhook removed');
									};
								}}
							>
								<input type="hidden" name="id" value={channel.id} />
								<Button type="submit" variant="destructive" size="sm">Confirm remove</Button>
							</form>
						{:else}
							<Button
								type="button"
								variant="ghost"
								size="sm"
								onclick={() => (pendingDelete = channel.id)}>Remove</Button
							>
						{/if}
					</div>
				</SettingsRow>
			{/each}
		{:else}
			<p class="px-4 py-3.5 text-sm text-muted-foreground">No webhooks yet.</p>
		{/if}
	</SettingsGroup>

	<form
		method="post"
		action="?/addChannel"
		use:enhance={() => {
			return async ({ result, update }) => {
				await update();
				if (result.type === 'success') toast.success(String(result.data?.message));
				else if (result.type === 'failure') toast.error(String(result.data?.message));
			};
		}}
	>
		<SettingsGroup title="Add a webhook">
			<SettingsRow label="Name" for="channel-name">
				<Input
					id="channel-name"
					name="name"
					maxlength={60}
					placeholder="Ops Slack"
					required
					class="w-full sm:w-64"
				/>
			</SettingsRow>
			<SettingsRow label="Format" for="channel-preset">
				<SelectField
					id="channel-preset"
					name="preset"
					bind:value={preset}
					options={presetOptions}
					class="w-full sm:w-64"
				/>
			</SettingsRow>
			<SettingsRow label="Webhook URL" for="channel-url" stacked>
				<Input
					id="channel-url"
					name="url"
					type="url"
					placeholder="https://hooks.example.com/…"
					required
				/>
			</SettingsRow>
			<div class="flex justify-end px-4 py-3.5">
				<Button type="submit">Add webhook</Button>
			</div>
		</SettingsGroup>
	</form>
</div>
