/** Tokens as a list needs them. */
import type { Access } from '#lib/server/access.ts';
import { listTokens, type TokenView } from '#lib/server/tokens.ts';
import type { TokenRow } from './tokens';

export function tokenRow(token: TokenView): TokenRow {
	const { limits, ...row } = token;
	void limits;
	return row;
}

export async function tokenRows(access: Access, projectId?: string): Promise<TokenRow[]> {
	return (await listTokens(access, { projectId })).map(tokenRow);
}
