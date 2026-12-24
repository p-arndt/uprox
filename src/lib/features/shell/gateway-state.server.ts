/**
 * Whether the gateway answers, for the shell of every page. The probe is shared
 * between requests and never holds one up for longer than PATIENCE_MS.
 */
import { gatewayModels } from '#lib/server/gateway-client.ts';

export type GatewayState = 'ok' | 'unavailable';

const PATIENCE_MS = 250;
const OK_TTL_MS = 10_000;
/** Shorter, so "Check again" reports a gateway that is back. */
const UNAVAILABLE_TTL_MS = 1_000;

export function createGatewayProbe(
	probe: () => Promise<GatewayState>,
	now: () => number = Date.now
): () => Promise<GatewayState> {
	// Until the first answer nothing is known to be wrong, so nothing is claimed.
	let last: GatewayState = 'ok';
	let checkedAt = -Infinity;
	let running: Promise<GatewayState> | null = null;

	function refresh(): Promise<GatewayState> {
		running ??= probe()
			.catch((): GatewayState => 'unavailable')
			.then((state) => {
				last = state;
				checkedAt = now();
				return state;
			})
			.finally(() => (running = null));
		return running;
	}

	return async () => {
		const ttl = last === 'ok' ? OK_TTL_MS : UNAVAILABLE_TTL_MS;
		if (now() - checkedAt < ttl) return last;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const patience = new Promise<GatewayState>((done) => {
			timer = setTimeout(() => done(last), PATIENCE_MS);
		});
		try {
			return await Promise.race([refresh(), patience]);
		} finally {
			clearTimeout(timer);
		}
	};
}

export const gatewayState = createGatewayProbe(async () =>
	(await gatewayModels()).status === 'ok' ? 'ok' : 'unavailable'
);
