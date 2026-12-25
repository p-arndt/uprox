/** Audit entries in words. */
import { LIMIT_FIELDS } from '#lib/features/limits/limit-draft.ts';

/** Around the name of the target: "removed a role from {name}". */
const SENTENCES: Record<string, [before: string, after?: string]> = {
	'token.create': ['created token'],
	'token.update': ['changed token'],
	'token.rotate': ['rotated token'],
	'token.reveal': ['showed token'],
	'token.revoke': ['revoked token'],
	'project.create': ['created project'],
	'project.update': ['changed project'],
	'project.delete': ['deleted project'],
	'team.create': ['created team'],
	'team.update': ['changed team'],
	'team.delete': ['deleted team'],
	'connection.create': ['added connection'],
	'connection.update': ['changed connection'],
	'connection.delete': ['deleted connection'],
	'alias.create': ['created alias'],
	'alias.update': ['changed alias'],
	'alias.delete': ['deleted alias'],
	'price.upsert': ['set the price of'],
	'price.update': ['changed the price of'],
	'price.delete': ['removed the price of'],
	'member.role': ['gave', 'a role'],
	'member.role_removed': ['removed a role from'],
	'member.remove': ['removed member'],
	'member.password_link': ['created a password link for'],
	'member.password_reset': ['set a new password through a link for'],
	'member.password_change': ['changed the password of'],
	'invitation.create': ['invited'],
	'invitation.revoke': ['withdrew the invitation for'],
	'invitation.accept': ['accepted an invitation as'],
	'settings.update': ['changed the settings']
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
	const [before, after = ''] = SENTENCES[action] ?? [action];
	return { before: showTeams ? before : before.replace(/ team$/, ' group'), name, after };
}

const FIELDS: Record<string, string> = {
	...Object.fromEntries(LIMIT_FIELDS.map((f) => [f.key, f.label])),
	name: 'Name',
	description: 'Description',
	teamId: 'Team',
	projectId: 'Project',
	environment: 'Environment',
	endpoints: 'Endpoints',
	expiresAt: 'Expiry',
	encryptedToken: 'Showing the token again',
	label: 'Label',
	baseUrl: 'Base URL',
	priority: 'Priority',
	nativeResponses: 'Responses API',
	key: 'Key',
	tokensRecopyableDefault: 'New tokens can be shown again',
	budgetAlertsEnabled: 'Budget alerts',
	budgetAlertThresholdPct: 'Alert threshold',
	budgetAlertEmail: 'Alert address',
	ssoSignupEnabled: 'Accounts through single sign-on',
	requestLogRetentionDays: 'Request log retention'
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
			f === 'teamId' && !showTeams ? 'Group' : f === 'slug' ? 'Slug' : (FIELDS[f] ?? f)
		);
	return shown.join(', ') || null;
}
