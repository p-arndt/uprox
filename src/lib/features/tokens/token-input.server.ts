/** Reads the token form. */
import { m } from '#lib/paraglide/messages.js';
import { InputError } from '#lib/server/input.ts';
import { parseExpiry } from '#lib/server/tokens.ts';
import { ENDPOINT_BUNDLES, endpointSelectionError } from '#lib/scopes.ts';

/** undefined keeps the current expiry. A chosen day counts until it ends, in UTC. */
export function expiryFrom(data: FormData, now = Date.now()): Date | null | undefined {
	if (data.get('expires') !== 'date') return parseExpiry(data.get('expires'), now);
	const day = data.get('expiresOn')?.toString() ?? '';
	const end = new Date(`${day}T23:59:59.999Z`);
	// a rolled over day such as February 30 is not the day that was asked for
	if (Number.isNaN(end.getTime()) || end.toISOString().slice(0, 10) !== day) {
		throw new InputError(m.tokens_choose_date(), 400, 'expiresAt');
	}
	return end;
}

/** The bundle decides, so ticks left over from "Only selected" do not count. */
export function endpointsFrom(data: FormData): string[] | undefined {
	const bundle = data.get('bundle')?.toString();
	if (bundle === undefined) return undefined;
	const named = ENDPOINT_BUNDLES.find((b) => b.id === bundle);
	if (named) return [...named.endpoints];
	const endpoints = data.getAll('endpoints').map(String);
	const problem = endpointSelectionError('selected', endpoints);
	if (problem) throw new InputError(problem, 400, 'endpoints');
	return endpoints;
}

export function nameFrom(data: FormData): string {
	const name = data.get('name')?.toString().trim() ?? '';
	if (!name) throw new InputError(m.tokens_enter_name(), 400, 'name');
	return name;
}
