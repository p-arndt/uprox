/**
 * The request log of uprox 0.32, copied after the configuration. It has a step of its
 * own, so that an installation that was imported without it can catch up later.
 *
 * Budgets are not touched: the import of the configuration already carried the spend
 * of the current day and month over.
 */
import { and, asc, eq, sql } from 'drizzle-orm';
import { writeAudit } from '#lib/server/audit.ts';
import { db, type Transaction } from '#lib/server/db/index.ts';
import { auditLog, project, team, token } from '#lib/server/db/schema.ts';
import { slugFor } from '#lib/server/input.ts';
import type { LegacyQuery } from '#lib/server/legacy-import.ts';

const BATCH_SIZE = 5000;

/** Sorts before every id, and stands for a service or token that is gone without a trace. */
const NO_ID = '00000000-0000-0000-0000-000000000000';

/**
 * One batch as JSON text, so that times keep their microseconds. Unauthenticated
 * attempts belong to no project and stay behind, as v1 does not log them either.
 */
const batchAfter = (id: string) => `
	select count(*)::int as rows, max(id::text) as last, json_agg(r)::text as json from (
		select id, created_at at time zone 'UTC' as created_at,
			case substr(action, 9)
				when 'chat' then 'generate'
				when 'responses' then 'generate'
				when 'transcriptions' then 'audio'
				else substr(action, 9)
			end as endpoint,
			'0.32 ' || substr(action, 9) as route,
			coalesce(service_id, '${NO_ID}') as project_id,
			coalesce(token_id, '${NO_ID}') as token_id,
			provider, model,
			case status when 'allow' then 'ok' else status end as status,
			coalesce(status_code, case status when 'deny' then 403 when 'error' then 502 else 200 end) as status_code,
			cost_usd, saved_usd, input_tokens, output_tokens,
			provider_cached_tokens as cache_read_tokens, cache_write_tokens,
			saved_input_tokens, saved_output_tokens, context_tier,
			coalesce(latency_ms, 0) as latency_ms, ip, detail
		from audit_log
		where id > '${id}' and action like 'gateway.%'
			and (service_id is not null or cost_usd is not null or input_tokens is not null)
		order by id limit ${BATCH_SIZE}
	) r`;

/** What the log refers to by name: deleted services and revoked tokens, which stay so. */
async function importRetired(tx: Transaction, legacy: LegacyQuery, teamId: string): Promise<void> {
	const services = await legacy<{
		id: string;
		name: string;
		description: string | null;
		createdAt: Date;
		deletedAt: Date;
	}>(
		`select id, name, description, created_at at time zone 'UTC' as "createdAt",
			deleted_at at time zone 'UTC' as "deletedAt"
		from service where deleted_at is not null`
	);
	for (const row of services) {
		await tx
			.insert(project)
			.values({ ...row, teamId, slug: slugFor(row.name) })
			.onConflictDoNothing();
	}
	const tokens = await legacy<{
		id: string;
		projectId: string;
		name: string;
		display: string;
		hashedToken: string;
		lastUsedAt: Date | null;
		createdAt: Date;
		revokedAt: Date;
	}>(
		`select t.id, t.service_id as "projectId", t.name, t.display, t.hashed_token as "hashedToken",
			t.last_used_at at time zone 'UTC' as "lastUsedAt",
			t.created_at at time zone 'UTC' as "createdAt",
			coalesce(t.revoked_at, s.deleted_at) at time zone 'UTC' as "revokedAt"
		from machine_token t join service s on s.id = t.service_id
		where t.revoked_at is not null or s.deleted_at is not null`
	);
	for (const row of tokens) await tx.insert(token).values(row).onConflictDoNothing();
}

/** The project may have moved to another team since the import, so its team decides. */
const insertBatch = (json: string, teamId: string) => sql`
	insert into request_log (
		id, request_id, created_at, endpoint, route, team_id, project_id, token_id, environment,
		provider, requested_model, model, status, status_code, cost_usd, saved_usd,
		input_tokens, output_tokens, cache_read_tokens, cache_write_tokens,
		saved_input_tokens, saved_output_tokens, context_tier, latency_ms, ip, detail
	)
	select r.id, 'old_' || replace(r.id::text, '-', ''), r.created_at, r.endpoint, r.route,
		coalesce(p.team_id, ${teamId}::uuid), r.project_id, r.token_id,
		coalesce(t.environment, 'production'),
		r.provider, r.model, r.model, r.status, r.status_code, r.cost_usd, r.saved_usd,
		r.input_tokens, r.output_tokens, r.cache_read_tokens, r.cache_write_tokens,
		r.saved_input_tokens, r.saved_output_tokens, r.context_tier, r.latency_ms, r.ip, r.detail
	from jsonb_to_recordset(${json}::text::jsonb) as r(
		id uuid, created_at timestamptz, endpoint text, route text, project_id uuid, token_id uuid,
		provider text, model text, status text, status_code int, cost_usd numeric, saved_usd numeric,
		input_tokens int, output_tokens int, cache_read_tokens int, cache_write_tokens int,
		saved_input_tokens int, saved_output_tokens int, context_tier text, latency_ms int,
		ip text, detail text
	)
	left join project p on p.id = r.project_id
	left join token t on t.id = r.token_id
	on conflict (id) do nothing`;

const HISTORY_ACTION = 'import.history';

const hasEntry = async (action: string) =>
	(
		await db
			.select({ id: auditLog.id })
			.from(auditLog)
			.where(and(eq(auditLog.action, action), eq(auditLog.targetType, 'settings')))
			.limit(1)
	).length > 0;

/** Whether the configuration came from 0.32 and the log has not followed yet. */
export async function isHistoryMissing(): Promise<boolean> {
	return (await hasEntry('import.run')) && !(await hasEntry(HISTORY_ACTION));
}

/** Copies the log in one transaction and returns the number of requests. */
export async function importHistory(legacy: LegacyQuery): Promise<number> {
	return db.transaction(async (tx) => {
		const [home] = await tx
			.select({ id: team.id })
			.from(team)
			.orderBy(asc(team.createdAt))
			.limit(1);
		if (!home) throw new Error('The new database has no team to import into');
		await importRetired(tx, legacy, home.id);
		let requests = 0;
		for (let last = NO_ID; ;) {
			const [batch] = await legacy<{ rows: number; last: string | null; json: string | null }>(
				batchAfter(last)
			);
			if (!batch?.last || !batch.json) break;
			await tx.execute(insertBatch(batch.json, home.id));
			requests += batch.rows;
			last = batch.last;
		}
		await writeAudit(tx, null, {
			action: HISTORY_ACTION,
			targetType: 'settings',
			detail: `${requests} requests`
		});
		return requests;
	});
}
