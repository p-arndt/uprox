/**
 * Turns one notification into the JSON body a webhook preset expects. Pure, so
 * the formats can be tested without a network. Every preset carries the same
 * facts: level, title, body and a link back to the dashboard when there is one.
 */
import type { NotificationLevel, WebhookPreset } from './kinds.ts';

export interface WebhookEventView {
	kind: string;
	level: NotificationLevel;
	title: string;
	body: string | null;
	/** path relative to the dashboard origin, e.g. "/app/tokens/1" */
	href: string | null;
	createdAt: Date;
}

/** Discord rejects content over 2000 characters; keep room for the link and title. */
const DISCORD_BODY_LIMIT = 1500;

const TEAMS_THEME: Record<NotificationLevel, string> = {
	info: '2F6FDB',
	warn: 'D98E04',
	danger: 'C0392B'
};

function absoluteLink(href: string | null, origin: string | null): string | null {
	if (!href) return null;
	return origin ? `${origin.replace(/\/$/, '')}${href}` : href;
}

function truncate(text: string, limit: number): string {
	return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

export function formatWebhookPayload(
	preset: WebhookPreset,
	event: WebhookEventView,
	origin: string | null = null
): Record<string, unknown> {
	const link = absoluteLink(event.href, origin);
	switch (preset) {
		case 'slack': {
			const lines = [`*[${event.level}] ${event.title}*`];
			if (event.body) lines.push(event.body);
			if (link) lines.push(`<${link}|Open in uprox>`);
			return {
				text: `[${event.level}] ${event.title}`,
				blocks: [{ type: 'section', text: { type: 'mrkdwn', text: lines.join('\n') } }]
			};
		}
		case 'teams':
			// MessageCard is the simplest shape Teams incoming webhooks still accept
			return {
				'@type': 'MessageCard',
				'@context': 'https://schema.org/extensions',
				summary: event.title,
				themeColor: TEAMS_THEME[event.level],
				title: `[${event.level}] ${event.title}`,
				text: event.body ?? '',
				potentialAction: link
					? [{ '@type': 'OpenUri', name: 'Open in uprox', targets: [{ os: 'default', uri: link }] }]
					: undefined
			};
		case 'discord': {
			const parts = [`**[${event.level}] ${event.title}**`];
			if (event.body) parts.push(truncate(event.body, DISCORD_BODY_LIMIT));
			if (link) parts.push(link);
			return { content: parts.join('\n') };
		}
		case 'generic':
			return {
				kind: event.kind,
				level: event.level,
				title: event.title,
				body: event.body,
				url: link,
				createdAt: event.createdAt.toISOString()
			};
	}
}
