<script lang="ts" module>
	import { m } from '#lib/paraglide/messages.js';
	import type { RowAction } from '#lib/components/data/row-menu.svelte';
	import type { TokenRow } from './tokens';

	export interface TokenTask {
		kind: 'edit' | 'show' | 'rotate' | 'revoke';
		token: TokenRow;
	}

	/** The menu of one token; empty when the reader may not change it. */
	export function tokenMenu(
		token: TokenRow,
		start: (task: TokenTask) => void,
		{ edit = true }: { edit?: boolean } = {}
	): RowAction[] {
		if (!token.writable) return [];
		const item = (label: string, kind: TokenTask['kind']) => ({
			label,
			onSelect: () => start({ kind, token })
		});
		return [
			...(edit ? [item(m.tokens_edit(), 'edit')] : []),
			...(token.recopyable ? [item(m.tokens_menu_show(), 'show')] : []),
			item(m.tokens_menu_rotate(), 'rotate'),
			{ ...item(m.tokens_menu_revoke(), 'revoke'), destructive: true }
		];
	}
</script>

<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { relativeLabel } from '#lib/components/data/relative-time.ts';
	import ConfirmDialog from '#lib/components/form/confirm-dialog.svelte';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { FORM_DIALOG } from './dialog-frame';
	import EditTokenDialog from './edit-token-dialog.svelte';
	import RevealToken from './reveal-token.svelte';
	import RotateTokenDialog from './rotate-token-dialog.svelte';
	import type { TokenDefaults, TokenProject } from './token-form';
	import { revokeConsequence, usedWithinDay } from './tokens';

	// Every change to a single token, wherever its menu stands.
	let {
		task = $bindable(),
		projects,
		defaults
	}: { task: TokenTask | null; projects: TokenProject[]; defaults: TokenDefaults } = $props();

	const close = () => (task = null);

	// The dialog still needs the token while it closes and for the toast after that.
	let revoking = $state.raw<TokenRow | null>(null);
	$effect.pre(() => {
		if (task?.kind === 'revoke') revoking = task.token;
	});

	function revokeText(token: TokenRow): string {
		const used = token.lastUsedAt;
		if (!used || !usedWithinDay(token)) return revokeConsequence();
		return m.tokens_revoke_last_used({
			when: relativeLabel(used.getTime(), Date.now()),
			consequence: revokeConsequence()
		});
	}
</script>

{#if task?.kind === 'edit' || task?.kind === 'show'}
	<Dialog.Root open onOpenChange={(value) => !value && close()}>
		<Dialog.Content class={FORM_DIALOG}>
			{#if task.kind === 'edit'}
				<EditTokenDialog
					token={task.token}
					{projects}
					environments={defaults.environments}
					onclose={close}
				/>
			{:else}
				<RevealToken token={task.token} onclose={close} />
			{/if}
		</Dialog.Content>
	</Dialog.Root>
{:else if task?.kind === 'rotate'}
	<RotateTokenDialog token={task.token} connect={defaults.connect} onclose={close} />
{/if}
{#if revoking}
	{const token = $derived(revoking)}
	<ConfirmDialog
		bind:open={() => task?.kind === 'revoke', (value) => !value && close()}
		title={m.tokens_revoke_title({ name: token.name })}
		description={revokeText(token)}
		actionLabel={m.tokens_revoke_token()}
		action="/app/tokens?/revoke"
		onDone={() => toast(m.tokens_named_revoked_toast({ name: token.name }))}
	>
		{#snippet fields()}<input type="hidden" name="id" value={token.id} />{/snippet}
	</ConfirmDialog>
{/if}
