/** Token rows and the decisions the token pages make about them. */
import { m } from '#lib/paraglide/messages.js';
import { endpointBadges } from '#lib/scopes.ts';
import type { TokenView } from '#lib/server/tokens.ts';

/** Limits stay behind on the server: only the token's own Limits tab needs them. */
export type TokenRow = Omit<TokenView, 'limits'>;

const DAY_MS = 86_400_000;

/** Whether an active token stops working within a week. */
export function expiresSoon(t: Pick<TokenRow, 'status' | 'expiresAt'>, now = Date.now()): boolean {
	return t.status === 'active' && t.expiresAt !== null && t.expiresAt.getTime() - now < 7 * DAY_MS;
}

export function usedWithinDay(t: Pick<TokenRow, 'lastUsedAt'>, now = Date.now()): boolean {
	return t.lastUsedAt !== null && now - t.lastUsedAt.getTime() < DAY_MS;
}

/** "Text generation", or the endpoints one by one. */
export const endpointsText = (endpoints: readonly string[]): string =>
	endpointBadges(endpoints).join(', ');

export const revokeConsequence = (): string => m.tokens_revoke_consequence();

const MAX_NAMES = 10;

/** The names in a bulk confirmation, cut so the dialog stays readable. */
export function nameList(names: readonly string[]): string {
	const more = names.length - MAX_NAMES;
	const shown = names.slice(0, MAX_NAMES).join(', ');
	return more > 0 ? m.tokens_names_and_more({ names: shown, count: more }) : shown;
}
