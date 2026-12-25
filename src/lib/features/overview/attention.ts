/** What on the overview needs someone to act, worst first. */
import { m } from '#lib/paraglide/messages.js';
import type { BudgetWarning } from '#lib/features/budget/budget.ts';
import { formatCount, formatUsd } from '#lib/format.ts';
import { resetLabel } from './month';

export interface AttentionRow {
	key: string;
	tone: 'alarm' | 'attention';
	text: string;
	link: { label: string; href: string };
}

export interface AttentionInput {
	budgets: (BudgetWarning & { mayChange: boolean })[];
	lastHour: { requests: number; errors: number; denied: number };
	/** requests without a price; 0 when the reader cannot set prices */
	unpriced: number;
	expiring: { id: string; name: string; expiresAt: Date }[];
	showTeams: boolean;
	now: Date;
}

const DAY_MS = 86_400_000;
const EXPIRY_NOTICE_MS = 7 * DAY_MS;
const MIN_REQUESTS = 5;
const FAILURE_SHARE = 0.2;

/** Tokens in use that stop working within a week. Unused ones are nobody's problem. */
export function expiringTokens<
	T extends { status: string; expiresAt: Date | null; lastUsedAt: Date | null }
>(tokens: readonly T[], now: Date): (T & { expiresAt: Date })[] {
	const until = now.getTime() + EXPIRY_NOTICE_MS;
	const since = now.getTime() - EXPIRY_NOTICE_MS;
	return tokens
		.filter(
			(t): t is T & { expiresAt: Date } =>
				t.status === 'active' &&
				t.expiresAt !== null &&
				t.expiresAt.getTime() <= until &&
				t.lastUsedAt !== null &&
				t.lastUsedAt.getTime() >= since
		)
		.sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime());
}

type Subject = 'organization' | 'team' | 'group' | 'project' | 'token';

/** A team is called a group until a second team exists, see showTeams. */
function subjectOf(b: BudgetWarning, showTeams: boolean): Subject {
	return b.scope === 'team' && !showTeams ? 'group' : b.scope;
}

const PAGES = { team: 'teams', project: 'projects', token: 'tokens' } as const;

function budgetLink(b: AttentionInput['budgets'][number]): AttentionRow['link'] {
	const label = b.mayChange ? m.requests_change_limit() : m.overview_link_view();
	if (b.scope === 'organization') {
		return { label, href: b.mayChange ? '/app/settings' : '/app/usage' };
	}
	const page = `/app/${PAGES[b.scope]}/${b.id}`;
	return { label, href: b.mayChange ? `${page}?tab=limits` : page };
}

function budgetText(b: AttentionInput['budgets'][number], showTeams: boolean, now: Date): string {
	const subject = subjectOf(b, showTeams);
	const window = b.window;
	const name = b.name;
	if (b.level === 'warn') {
		const percent = Math.floor(b.fraction * 100);
		switch (subject) {
			case 'organization':
				return m.overview_budget_warn_organization({ window, percent });
			case 'team':
				return m.overview_budget_warn_team({ window, percent, name });
			case 'group':
				return m.overview_budget_warn_group({ window, percent, name });
			case 'project':
				return m.overview_budget_warn_project({ window, percent, name });
			default:
				return m.overview_budget_warn_token({ window, percent, name });
		}
	}
	const values = {
		window,
		name,
		spent: formatUsd(b.spentUsd),
		budget: formatUsd(b.budgetUsd),
		reset: resetLabel(b.window, now)
	};
	switch (subject) {
		case 'organization':
			return m.overview_budget_over_organization(values);
		case 'team':
			return m.overview_budget_over_team(values);
		case 'group':
			return m.overview_budget_over_group(values);
		case 'project':
			return m.overview_budget_over_project(values);
		default:
			return m.overview_budget_over_token(values);
	}
}

function budgetRow(
	b: AttentionInput['budgets'][number],
	showTeams: boolean,
	now: Date
): AttentionRow {
	return {
		key: `budget:${b.scope}:${b.id}`,
		tone: b.level === 'over' ? 'alarm' : 'attention',
		text: budgetText(b, showTeams, now),
		link: budgetLink(b)
	};
}

function failureRow({ requests, errors, denied }: AttentionInput['lastHour']): AttentionRow[] {
	const bad = errors + denied;
	if (requests < MIN_REQUESTS || bad / requests < FAILURE_SHARE) return [];
	return [
		{
			key: 'failures',
			tone: 'alarm',
			text: m.overview_failures({ bad: formatCount(bad), requests: formatCount(requests) }),
			link: {
				label: m.overview_link_view_requests(),
				href: `/app/requests?status=${denied > errors ? 'denied' : 'error'}&range=1h`
			}
		}
	];
}

function expiryText(name: string, expiresAt: Date, now: Date): string {
	const days = Math.floor((expiresAt.getTime() - now.getTime()) / DAY_MS);
	if (days < 1) return m.overview_expiry_soon({ name });
	if (days === 1) return m.overview_expiry_tomorrow({ name });
	return m.overview_expiry_days({ name, days });
}

export function attentionRows(input: AttentionInput): AttentionRow[] {
	const { budgets, lastHour, unpriced, expiring, showTeams, now } = input;
	const budget = (level: BudgetWarning['level']) =>
		budgets.filter((b) => b.level === level).map((b) => budgetRow(b, showTeams, now));
	return [
		...budget('over'),
		...failureRow(lastHour),
		...budget('warn'),
		...expiring.map((t): AttentionRow => ({
			key: `expiry:${t.id}`,
			tone: 'attention',
			text: expiryText(t.name, t.expiresAt, now),
			link: { label: m.overview_link_view_token(), href: `/app/tokens/${t.id}` }
		})),
		...(unpriced > 0
			? [
					{
						key: 'unpriced',
						tone: 'attention' as const,
						text: m.overview_unpriced({ count: unpriced, shown: formatCount(unpriced) }),
						link: { label: m.overview_link_set_prices(), href: '/app/models' }
					}
				]
			: [])
	];
}
