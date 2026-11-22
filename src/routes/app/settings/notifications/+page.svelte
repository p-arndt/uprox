<script lang="ts">
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import {
		cellName,
		EMAIL_CHANNEL,
		WEBHOOK_PRESET_LABELS
	} from '#lib/features/notifications/kinds.ts';
	import SettingsSection from '../settings-section.svelte';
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

	let pendingDelete = $state<string | null>(null);
</script>

<div class="space-y-10">
	<SectionTitle
		title="Notifications"
		description="What gets announced, and where. The bell in the top bar always shows everything you are sent."
	/>

	<SettingsSection {draft}>
		<div class="space-y-3">
			<h3 class="text-sm font-medium">Event matrix</h3>
			<p class="text-xs text-muted-foreground">
				Org admins receive every event. Team admins receive their team's events, and members receive
				the events about their own tokens and sandbox. Turning a channel on here sends that event
				there too.
			</p>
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
		</div>
	</SettingsSection>

	<section class="space-y-4">
		<div class="space-y-1">
			<h3 class="text-sm font-medium">Webhooks</h3>
			<p class="text-xs text-muted-foreground">
				Post events to Slack, Microsoft Teams, Discord or any endpoint that accepts JSON. The URL is
				stored encrypted and is not shown again after you save it.
			</p>
		</div>

		{#if data.channels.length > 0}
			<ul class="divide-y rounded-2xl border">
				{#each data.channels as channel (channel.id)}
					<li class="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
						<div class="min-w-0">
							<div class="text-sm font-medium">{channel.name}</div>
							<div class="mono-data text-xs text-muted-foreground">
								{WEBHOOK_PRESET_LABELS[channel.preset]} · {channel.urlHost}
							</div>
						</div>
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
					</li>
				{/each}
			</ul>
		{:else}
			<p
				class="rounded-2xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground"
			>
				No webhooks yet.
			</p>
		{/if}

		<form
			method="post"
			action="?/addChannel"
			class="grid max-w-2xl gap-3 sm:grid-cols-[1fr_auto]"
			use:enhance={() => {
				return async ({ result, update }) => {
					await update();
					if (result.type === 'success') toast.success(String(result.data?.message));
					else if (result.type === 'failure') toast.error(String(result.data?.message));
				};
			}}
		>
			<div class="space-y-2">
				<Label for="channel-name">Name</Label>
				<Input id="channel-name" name="name" maxlength={60} placeholder="Ops Slack" required />
			</div>
			<div class="space-y-2">
				<Label for="channel-preset">Format</Label>
				<select
					id="channel-preset"
					name="preset"
					class="flex h-9 w-full rounded-md border bg-background px-3 text-sm"
				>
					{#each data.presets as preset (preset)}
						<option value={preset}>{WEBHOOK_PRESET_LABELS[preset]}</option>
					{/each}
				</select>
			</div>
			<div class="space-y-2 sm:col-span-2">
				<Label for="channel-url">Webhook URL</Label>
				<Input
					id="channel-url"
					name="url"
					type="url"
					placeholder="https://hooks.example.com/…"
					required
				/>
			</div>
			<div class="sm:col-span-2">
				<Button type="submit">Add webhook</Button>
			</div>
		</form>
	</section>
</div>
