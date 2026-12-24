/** What on the overview needs someone to act, worst first. */
import type { BudgetWarning } from '#lib/features/budget/budget.ts';
import { teamNoun } from '#lib/features/members/places.ts';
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

function subject(b: BudgetWarning, showTeams: boolean): string {
	if (b.scope === 'organization') return 'The organization';
	const noun = b.scope === 'team' ? teamNoun(showTeams) : b.scope;
	return `${noun.charAt(0).toUpperCase()}${noun.slice(1)} ${b.name}`;
}

const PAGES = { team: 'teams', project: 'projects', token: 'tokens' } as const;

function budgetLink(b: AttentionInput['budgets'][number]): AttentionRow['link'] {
	const label = b.mayChange ? 'Change limit' : 'View';
	if (b.scope === 'organization') {
		return { label, href: b.mayChange ? '/app/settings' : '/app/usage' };
	}
	const page = `/app/${PAGES[b.scope]}/${b.id}`;
	return { label, href: b.mayChange ? `${page}?tab=limits` : page };
}

function budgetRow(
	b: AttentionInput['budgets'][number],
	showTeams: boolean,
	now: Date
): AttentionRow {
	const who = subject(b, showTeams);
	const text =
		b.level === 'over'
			? `${who} has used its ${b.window} budget: ${formatUsd(b.spentUsd)} of ${formatUsd(b.budgetUsd)}. Requests are refused until ${resetLabel(b.window, now)}.`
			: `${who} has used ${Math.floor(b.fraction * 100)}% of its ${b.window} budget.`;
	return {
		key: `budget:${b.scope}:${b.id}`,
		tone: b.level === 'over' ? 'alarm' : 'attention',
		text,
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
			text: `${formatCount(bad)} of ${formatCount(requests)} requests failed or were refused in the last hour.`,
			link: {
				label: 'View requests',
				href: `/app/requests?status=${denied > errors ? 'denied' : 'error'}&range=1h`
			}
		}
	];
}

function expiryText(name: string, expiresAt: Date, now: Date): string {
	const days = Math.floor((expiresAt.getTime() - now.getTime()) / DAY_MS);
	const when = days < 1 ? 'within a day' : days === 1 ? 'in 1 day' : `in ${days} days`;
	return `Token ${name} expires ${when}.`;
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
			link: { label: 'View token', href: `/app/tokens/${t.id}` }
		})),
		...(unpriced > 0
			? [
					{
						key: 'unpriced',
						tone: 'attention' as const,
						text: `${formatCount(unpriced)} ${unpriced === 1 ? 'request has' : 'requests have'} no price, so ${unpriced === 1 ? "it doesn't" : "they don't"} count towards budgets.`,
						link: { label: 'Set prices', href: '/app/models' }
					}
				]
			: [])
	];
}
