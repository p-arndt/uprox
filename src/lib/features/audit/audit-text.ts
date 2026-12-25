/** Audit entries in words. */
import { m } from '#lib/paraglide/messages.js';
import { aroundSlot, SLOT } from '#lib/i18n.ts';
import { LIMIT_FIELDS } from '#lib/features/limits/limit-draft.ts';

/** Around the name of the target: "removed a role from {name}". */
const SENTENCES: Record<string, () => string> = {
	'token.create': () => m.audit_token_create({ name: SLOT }),
	'token.update': () => m.audit_token_update({ name: SLOT }),
	'token.rotate': () => m.audit_token_rotate({ name: SLOT }),
	'token.reveal': () => m.audit_token_reveal({ name: SLOT }),
	'token.revoke': () => m.audit_token_revoke({ name: SLOT }),
	'project.create': () => m.audit_project_create({ name: SLOT }),
	'project.update': () => m.audit_project_update({ name: SLOT }),
	'project.delete': () => m.audit_project_delete({ name: SLOT }),
	'team.create': () => m.audit_team_create({ name: SLOT }),
	'team.update': () => m.audit_team_update({ name: SLOT }),
	'team.delete': () => m.audit_team_delete({ name: SLOT }),
	'connection.create': () => m.audit_connection_create({ name: SLOT }),
	'connection.update': () => m.audit_connection_update({ name: SLOT }),
	'connection.delete': () => m.audit_connection_delete({ name: SLOT }),
	'alias.create': () => m.audit_alias_create({ name: SLOT }),
	'alias.update': () => m.audit_alias_update({ name: SLOT }),
	'alias.delete': () => m.audit_alias_delete({ name: SLOT }),
	'price.upsert': () => m.audit_price_upsert({ name: SLOT }),
	'price.update': () => m.audit_price_update({ name: SLOT }),
	'price.delete': () => m.audit_price_delete({ name: SLOT }),
	'member.role': () => m.audit_member_role({ name: SLOT }),
	'member.role_removed': () => m.audit_member_role_removed({ name: SLOT }),
	'member.remove': () => m.audit_member_remove({ name: SLOT }),
	'member.password_link': () => m.audit_member_password_link({ name: SLOT }),
	'member.password_reset': () => m.audit_member_password_reset({ name: SLOT }),
	'member.password_change': () => m.audit_member_password_change({ name: SLOT }),
	'invitation.create': () => m.audit_invitation_create({ name: SLOT }),
	'invitation.revoke': () => m.audit_invitation_revoke({ name: SLOT }),
	'invitation.accept': () => m.audit_invitation_accept({ name: SLOT }),
	'settings.update': () => m.audit_settings_update()
};

/** Where teams are not shown, the same entries say "group". */
const GROUP_SENTENCES: Record<string, () => string> = {
	'team.create': () => m.audit_group_create({ name: SLOT }),
	'team.update': () => m.audit_group_update({ name: SLOT }),
	'team.delete': () => m.audit_group_delete({ name: SLOT })
};

export interface AuditSentence {
	before: string;
	name: string | null;
	after: string;
}

/** An unknown action shows its raw key, so nothing in the log is hidden. */
export function auditSentence(
	action: string,
	name: string | null,
	showTeams: boolean
): AuditSentence {
	const sentence = (!showTeams && GROUP_SENTENCES[action]) || SENTENCES[action];
	if (!sentence) return { before: action, name, after: '' };
	const [before, after] = aroundSlot(sentence());
	return { before: before.trim(), name, after: after.trim() };
}

const FIELDS: Record<string, () => string> = {
	...Object.fromEntries(LIMIT_FIELDS.map((f) => [f.key, f.label])),
	name: () => m.audit_field_name(),
	description: () => m.audit_field_description(),
	teamId: () => m.audit_field_team(),
	projectId: () => m.audit_field_project(),
	environment: () => m.audit_field_environment(),
	endpoints: () => m.audit_field_endpoints(),
	expiresAt: () => m.audit_field_expires_at(),
	encryptedToken: () => m.audit_field_encrypted_token(),
	label: () => m.audit_field_label(),
	baseUrl: () => m.audit_field_base_url(),
	priority: () => m.audit_field_priority(),
	nativeResponses: () => m.audit_field_native_responses(),
	key: () => m.audit_field_key(),
	tokensRecopyableDefault: () => m.audit_field_tokens_recopyable(),
	budgetAlertsEnabled: () => m.audit_field_budget_alerts(),
	budgetAlertThresholdPct: () => m.audit_field_alert_threshold(),
	budgetAlertEmail: () => m.audit_field_alert_address(),
	ssoSignupEnabled: () => m.audit_field_sso_signup(),
	requestLogRetentionDays: () => m.audit_field_request_log_retention()
};
/** Stored next to another field that already says it. */
const IMPLIED = new Set(['encryptedKey', 'keyHint']);

const isFieldList = (action: string) =>
	action.endsWith('.update') && !action.startsWith('alias.') && !action.startsWith('price.');

/** Changed fields by the names the console uses; any other detail as it was written. */
export function auditDetails(
	action: string,
	detail: string | null,
	showTeams: boolean
): string | null {
	if (!detail) return null;
	const setsLimits = /^(token|project|team)\.create$/.test(action);
	if (!isFieldList(action) && !setsLimits) return detail;
	const fields = detail.split(', ').filter((f) => !IMPLIED.has(f));
	// a slug follows the name everywhere but on a connection, where it is edited itself
	const shown = fields
		.filter((f) => f !== 'slug' || !fields.includes('name'))
		.map((f) =>
			f === 'teamId' && !showTeams
				? m.audit_field_group()
				: f === 'slug'
					? m.audit_field_slug()
					: (FIELDS[f]?.() ?? f)
		);
	return shown.join(', ') || null;
}
