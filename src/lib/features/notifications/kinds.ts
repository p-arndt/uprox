/**
 * The notification kinds: what can be announced, how severe it is, and whether
 * email carries it by default. Pure, so the Settings matrix and the server share
 * one list.
 */

export type NotificationLevel = 'info' | 'warn' | 'danger';

export interface NotificationKindDef {
	id: string;
	label: string;
	/** one line for the Settings matrix */
	description: string;
	/** whether email carries this kind until an admin changes the matrix */
	emailByDefault: boolean;
}

export const NOTIFICATION_KINDS = [
	{
		id: 'budget.warn',
		label: 'Budget threshold reached',
		description: 'A team, project, environment or token reached the warn threshold of a budget.',
		emailByDefault: true
	},
	{
		id: 'budget.over',
		label: 'Budget exceeded',
		description: 'A team, project, environment, token or the instance went over a budget.',
		emailByDefault: true
	},
	{
		id: 'token.expiring',
		label: 'Token expiring',
		description: 'A token expires within the next 7 days.',
		emailByDefault: false
	},
	{
		id: 'token.unused',
		label: 'Token unused',
		description: 'A live token has not been used for 30 days.',
		emailByDefault: false
	},
	{
		id: 'provider.test_failed',
		label: 'Provider key test failed',
		description: 'A stored provider key failed its connection test.',
		emailByDefault: false
	},
	{
		id: 'provider.auth_errors',
		label: 'Provider rejecting credentials',
		description: 'An upstream provider answered 401 or 403 at least 5 times in 5 minutes.',
		emailByDefault: false
	},
	{
		id: 'project.error_rate',
		label: 'Error-rate spike',
		description: 'Over 20% of a project’s requests failed in the last 15 minutes.',
		emailByDefault: false
	},
	{
		id: 'project.latency',
		label: 'Latency spike',
		description: 'A project’s p95 latency in the last 15 minutes is over twice its 7-day p95.',
		emailByDefault: false
	},
	{
		id: 'member.joined',
		label: 'New member joined',
		description: 'Someone accepted an invitation or signed in through SSO for the first time.',
		emailByDefault: false
	}
] as const satisfies readonly NotificationKindDef[];

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number]['id'];

const KIND_IDS: ReadonlySet<string> = new Set(NOTIFICATION_KINDS.map((k) => k.id));

export function isNotificationKind(value: string): value is NotificationKind {
	return KIND_IDS.has(value);
}

/** The rule-matrix key of the built-in email channel. */
export const EMAIL_CHANNEL = 'email';

/** A matrix cell's form field name, shared by the page and its action. */
export function cellName(kind: string, channelKey: string): string {
	return `rule|${kind}|${channelKey}`;
}

export const WEBHOOK_PRESETS = ['slack', 'teams', 'discord', 'generic'] as const;
export type WebhookPreset = (typeof WEBHOOK_PRESETS)[number];

export const WEBHOOK_PRESET_LABELS: Record<WebhookPreset, string> = {
	slack: 'Slack',
	teams: 'Microsoft Teams',
	discord: 'Discord',
	generic: 'Generic JSON'
};

export function isWebhookPreset(value: string): value is WebhookPreset {
	return (WEBHOOK_PRESETS as readonly string[]).includes(value);
}

export function levelOf(value: string): NotificationLevel {
	return value === 'danger' || value === 'warn' ? value : 'info';
}
