import { describe, expect, it } from 'vitest';
import {
	formatWebhookPayload,
	type WebhookEventView
} from '#lib/features/notifications/webhook-format.ts';
import type { WebhookPreset } from '#lib/features/notifications/kinds.ts';

const event: WebhookEventView = {
	kind: 'budget.over',
	level: 'danger',
	title: 'Team Ops is over its daily budget',
	body: 'Spend: $12.00 of $10.00 (120%).',
	href: '/app/teams/t1',
	createdAt: new Date('2026-01-01T00:00:00Z')
};
const origin = 'https://uprox.example.com';

describe('webhook presets', () => {
	it.each<[WebhookPreset, string | null, (body: Record<string, unknown>) => string]>([
		[
			'slack',
			origin,
			(body) => {
				expect(body.text).toBe('[danger] Team Ops is over its daily budget');
				const blocks = body.blocks as Array<{ text: { text: string } }>;
				return blocks[0]?.text.text ?? '';
			}
		],
		[
			'teams',
			origin,
			(body) => {
				expect(body['@type']).toBe('MessageCard');
				expect(body.themeColor).toBe('C0392B');
				const actions = body.potentialAction as Array<{ targets: Array<{ uri: string }> }>;
				return actions[0]?.targets[0]?.uri ?? '';
			}
		],
		[
			'discord',
			origin,
			(body) => {
				expect(String(body.content)).toContain('**[danger] Team Ops is over its daily budget**');
				return String(body.content);
			}
		],
		[
			'generic',
			origin,
			(body) => {
				expect(body).toMatchObject({
					kind: 'budget.over',
					level: 'danger',
					createdAt: '2026-01-01T00:00:00.000Z'
				});
				return String(body.url);
			}
		]
	])('%s links to the absolute dashboard URL', (preset, base, pick) => {
		const body = formatWebhookPayload(preset, event, base);
		expect(pick(body)).toContain(`${origin}/app/teams/t1`);
	});

	it.each<WebhookPreset>(['slack', 'teams', 'discord', 'generic'])(
		'%s keeps a relative link when no origin is known',
		(preset) => {
			const json = JSON.stringify(formatWebhookPayload(preset, event, null));
			expect(json).toContain('/app/teams/t1');
			expect(json).not.toContain(origin);
		}
	);

	it.each<WebhookPreset>(['slack', 'teams', 'discord', 'generic'])(
		'%s omits the link for an event without one',
		(preset) => {
			const json = JSON.stringify(formatWebhookPayload(preset, { ...event, href: null }, origin));
			expect(json).not.toContain('/app/teams/t1');
		}
	);

	it('truncates a Discord body past its content limit', () => {
		const long = { ...event, body: 'x'.repeat(5000) };
		const content = String(formatWebhookPayload('discord', long, origin).content);
		expect(content.length).toBeLessThan(2000);
	});
});
