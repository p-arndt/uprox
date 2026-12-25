import { csvRow } from '#lib/features/usage/csv.ts';
import {
	dimensionLabel,
	normalizeGroupBy,
	parseFilters,
	valueHint,
	valueLabel
} from '#lib/features/usage/group.ts';
import { normalizeBucket, resolveUsageRange } from '#lib/features/usage/range.ts';
import { forbidden, requireActor } from '#lib/server/access.ts';
import {
	orgUsageByDimension,
	orgUsageSeriesGrouped
} from '#lib/server/usage-queries/by-dimension.ts';
import type { RequestHandler } from './$types';

/** Without a byte order mark Excel reads the file in the local code page. */
const BYTE_ORDER_MARK = String.fromCharCode(0xfeff);

/** The file is English whatever language the person who downloads it reads. */
const EN = { locale: 'en' } as const;

/**
 * What the usage page shows, as a file. It takes the query string of the page, so a view and
 * its export cannot disagree. `shape=timeseries` has one row per time and series, everything
 * else one row per series.
 */
export const GET: RequestHandler = async (event) => {
	const { access } = requireActor(event);
	if (!access.canAnywhere('usage.read')) forbidden();
	const visibility = access.visibility('usage.read');

	const params = event.url.searchParams;
	const range = resolveUsageRange(params.get('range'), {
		from: params.get('from'),
		to: params.get('to')
	});
	const groupBy = normalizeGroupBy(params.get('group'));
	const filters = parseFilters(params.getAll('f'));
	const name = dimensionLabel(groupBy, EN);
	const usd = (value: number) => Number(value.toFixed(6));
	const lines: (string | number)[][] = [];

	if (params.get('shape') === 'timeseries') {
		const grouped = await orgUsageSeriesGrouped(visibility, range, groupBy, {
			unit: normalizeBucket(params.get('bucket')),
			filters
		});
		lines.push(['Time (UTC)', name, 'Spend (USD)', 'Requests', 'Refused', 'Tokens']);
		for (const series of grouped.series) {
			const label = valueLabel(groupBy, series.key, series.label, EN);
			grouped.buckets.forEach((bucket, i) => {
				const p = series.points[i];
				if (p) lines.push([bucket, label, usd(p.costUsd), p.requests, p.denied, p.tokens]);
			});
		}
	} else {
		lines.push([
			name,
			'Detail',
			'Spend (USD)',
			'Requests',
			'Refused',
			'Input tokens',
			'Output tokens',
			'USD per 1M tokens'
		]);
		for (const r of await orgUsageByDimension(visibility, range, groupBy, { filters })) {
			lines.push([
				valueLabel(groupBy, r.key, r.label, EN),
				valueHint(groupBy, r.key, r.hint, EN) ?? '',
				usd(r.costUsd),
				r.requests,
				r.denied,
				r.inputTokens,
				r.outputTokens,
				r.ratePerMtok == null ? '' : usd(r.ratePerMtok)
			]);
		}
	}

	const day = new Date().toISOString().slice(0, 10);
	return new Response(BYTE_ORDER_MARK + lines.map(csvRow).join('\r\n'), {
		headers: {
			'content-type': 'text/csv; charset=utf-8',
			'content-disposition': `attachment; filename="uprox-usage-${groupBy}-${range.key}-${day}.csv"`,
			'cache-control': 'no-store'
		}
	});
};
