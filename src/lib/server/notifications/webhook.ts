/**
 * Outbound webhook delivery. Webhook URLs are bearer secrets (Slack and Teams put
 * the token in the path), so nothing here logs the URL, only the channel name and
 * the reason a delivery failed.
 */

/** A receiver that does not answer within this long counts as failed. */
export const WEBHOOK_TIMEOUT_MS = 5_000;

export type WebhookResult = { ok: true; status: number } | { ok: false; reason: string };

export async function postWebhook(url: string, body: unknown): Promise<WebhookResult> {
	try {
		const response = await fetch(url, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
			redirect: 'error'
		});
		if (!response.ok) return { ok: false, reason: `HTTP ${response.status}` };
		return { ok: true, status: response.status };
	} catch (err) {
		const reason = err instanceof Error ? err.name : 'unknown error';
		return { ok: false, reason };
	}
}
