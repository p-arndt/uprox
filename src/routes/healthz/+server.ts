import { db } from '#lib/server/db/index.ts';
import type { RequestHandler } from './$types';

/** Load-balancer probe: 200 when the database answers, 503 otherwise. */
export const GET: RequestHandler = async () => {
	try {
		await db.execute('SELECT 1');
		return Response.json({ status: 'ok' });
	} catch {
		return Response.json({ status: 'unavailable' }, { status: 503 });
	}
};
