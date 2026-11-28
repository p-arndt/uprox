/**
 * Audit action labels. The filter parsing that used to live here moved to
 * features/requests/filter.ts. Pure, so the client can import it.
 */

const GATEWAY_LABELS: Record<string, string> = {
	chat: 'Chat request',
	responses: 'Responses request',
	embeddings: 'Embeddings request',
	models: 'Model list request',
	images: 'Image request',
	files: 'Files request',
	transcriptions: 'Transcription request',
	realtime: 'Realtime session'
};

const NOUNS: Record<string, string> = {
	token: 'Token',
	template: 'Template',
	pricing: 'Model price',
	provider: 'Provider',
	project: 'Project',
	member: 'Member',
	settings: 'Settings',
	org: 'Organization'
};

const VERBS: Record<string, string> = {
	create: 'created',
	update: 'updated',
	upsert: 'saved',
	delete: 'deleted',
	revoke: 'revoked',
	reveal: 'revealed',
	promote: 'promoted',
	rotate: 'rotated',
	deny: 'denied',
	sync: 'synced',
	backfill: 'backfilled'
};

/**
 * A readable label for a raw action id (`token.revoke` → "Token revoked").
 * Unknown ids fall back to the raw id, which is still searchable.
 */
export function actionLabel(action: string): string {
	const [ns = '', verb] = action.split('.', 2);
	if (ns === 'gateway' && verb && GATEWAY_LABELS[verb]) return GATEWAY_LABELS[verb];
	// Older gateway denials are stored as `policy.deny`; that namespace stays readable.
	if ((ns === 'template' || ns === 'policy') && verb === 'deny') return 'Denied by template';
	const noun = NOUNS[ns];
	const past = verb ? VERBS[verb] : undefined;
	return noun && past ? `${noun} ${past}` : action;
}
