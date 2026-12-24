import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BudgetStatus } from '#lib/features/budget/budget.ts';
import { appendPage, countNew, mergeFresh } from '#lib/features/requests/feed.ts';
import { formatCost } from '#lib/features/requests/money.ts';
import { costKind, explain } from '#lib/features/requests/outcome.ts';
import { startPolling } from '#lib/features/requests/poller.ts';
import { blockedUntil, budgetRules } from '#lib/features/requests/rules.ts';
import type { RequestEntry, RequestPage } from '#lib/features/requests/types.ts';
import type { EffectiveLimits } from '#lib/server/gateway-client.ts';

describe('explain', () => {
	const ended = (status: string, statusCode: number, detail: string | null = null) =>
		explain({
			status,
			statusCode,
			detail,
			connectionId: statusCode === 404 ? null : 'c1',
			provider: 'openai'
		} as RequestEntry);

	it('says nothing about a request that went through', () => {
		expect(ended('ok', 200)).toBeNull();
	});

	it('names the kind of rule behind each refusal', () => {
		expect(ended('deny', 402)?.rules).toBe('budget');
		expect(ended('deny', 403)?.rules).toBe('access');
		expect(ended('deny', 429)?.rules).toBe('rate');
	});

	it('does not blame uprox limits for a 429 of the provider', () => {
		const own = ended('error', 429, 'provider error');
		expect(own?.rules).toBeNull();
		expect(own?.title).toBe('The provider answered with 429');
	});

	it('offers the next step where there is one', () => {
		expect(ended('error', 404)?.offer).toBe('models');
		expect(ended('error', 502)?.offer).toBe('test');
	});
});

describe('cost', () => {
	it('tells free, cached, unpriced and unused requests apart', () => {
		const entry = { costUsd: null, savedUsd: null, inputTokens: null, outputTokens: null };
		expect(costKind(entry)).toBe('none');
		expect(costKind({ ...entry, inputTokens: 5 })).toBe('unpriced');
		expect(costKind({ ...entry, inputTokens: 5, costUsd: '0' })).toBe('priced');
		expect(costKind({ ...entry, costUsd: '0', savedUsd: '0.1' })).toBe('cached');
	});

	it('keeps two digits of a cost below a cent', () => {
		expect(formatCost('0.000423')).toBe('$0.00042');
		expect(formatCost(1234.5)).toBe('$1,234.50');
		expect(formatCost(0)).toBe('$0.00');
	});
});

describe('the live list', () => {
	const page = (ids: number[], nextCursor: string | null = null) =>
		({
			entries: ids.map((n) => ({ id: String(n), createdAt: new Date(n * 1000) })),
			nextCursor
		}) as unknown as RequestPage;
	const ids = (p: RequestPage) => p.entries.map((e) => Number(e.id));

	it('counts and adds only unknown rows, and keeps the cursor of the loaded pages', () => {
		const shown = page([5, 4, 3], 'old');
		expect(countNew(shown, page([7, 6, 5], 'new'))).toBe(2);
		const merged = mergeFresh(shown, page([7, 6, 5], 'new'));
		expect(ids(merged)).toEqual([7, 6, 5, 4, 3]);
		expect(merged.nextCursor).toBe('old');
	});

	it('puts a row that was written late in its place', () => {
		expect(ids(mergeFresh(page([6, 4]), page([6, 5, 4])))).toEqual([6, 5, 4]);
	});

	it('starts over when rows in between may be missing', () => {
		const fresh = page([9, 8], 'new');
		expect(mergeFresh(page([5, 4], 'old'), fresh)).toBe(fresh);
	});

	it('does not repeat a row on the next page', () => {
		expect(ids(appendPage(page([5, 4]), page([4, 3])))).toEqual([5, 4, 3]);
	});
});

describe('startPolling', () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => void vi.useRealTimers());

	function tab() {
		const target = new EventTarget();
		return Object.assign(target, {
			hidden: false,
			show(visible: boolean) {
				this.hidden = !visible;
				target.dispatchEvent(new Event('visibilitychange'));
			}
		});
	}
	const asPage = (t: ReturnType<typeof tab>) => t as unknown as Document;

	it('pauses in a hidden tab and reads at once when it is shown again', async () => {
		const page = tab();
		const run = vi.fn(async () => {});
		const stop = startPolling({ intervalMs: 1000, run, page: asPage(page) });
		await vi.advanceTimersByTimeAsync(1000);
		expect(run).toHaveBeenCalledTimes(2);
		page.show(false);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(run).toHaveBeenCalledTimes(2);
		page.show(true);
		await vi.advanceTimersByTimeAsync(0);
		expect(run).toHaveBeenCalledTimes(3);
		stop();
		await vi.advanceTimersByTimeAsync(10_000);
		expect(run).toHaveBeenCalledTimes(3);
	});

	it('never runs twice at the same time', async () => {
		const page = tab();
		let finish = () => {};
		const run = vi.fn(() => new Promise<void>((done) => (finish = done)));
		const stop = startPolling({ intervalMs: 1000, run, page: asPage(page) });
		page.show(false);
		page.show(true);
		await vi.advanceTimersByTimeAsync(5000);
		expect(run).toHaveBeenCalledTimes(1);
		finish();
		await vi.advanceTimersByTimeAsync(1000);
		expect(run).toHaveBeenCalledTimes(2);
		stop();
	});

	it('gives up after failures in a row, not in total', async () => {
		const outcomes = [false, false, true, false, false, false];
		const onStopped = vi.fn();
		const run = vi.fn(async () => {
			if (!outcomes[run.mock.calls.length - 1]) throw new Error('offline');
		});
		startPolling({ intervalMs: 1000, run, onStopped, page: asPage(tab()) });
		await vi.advanceTimersByTimeAsync(20_000);
		expect(run).toHaveBeenCalledTimes(6);
		expect(onStopped).toHaveBeenCalledExactlyOnceWith('failed');
	});
});

describe('budget rules', () => {
	const now = new Date('2026-06-15T12:00:00Z');
	const project = { scope: 'project', id: 'p1', name: 'Bot' };
	const organization = { scope: 'organization', id: null, name: null };
	const limits = {
		budgets: [
			{ source: organization, window: 'month', limitUsd: 100 },
			{ source: project, window: 'day', limitUsd: 5 }
		]
	} as unknown as EffectiveLimits;
	const statuses = [
		{ scope: 'project', id: 'p1', name: 'Bot', daily: { spentUsd: 5, budgetUsd: 5, fraction: 1 } }
	] as unknown as BudgetStatus[];

	it('puts the full budget first and does not invent the spend of a hidden level', () => {
		const rules = budgetRules(limits, statuses, () => null, now);
		expect(rules.map((r) => [r.source.scope, r.spentUsd, r.usedUp])).toEqual([
			['project', 5, true],
			['organization', null, false]
		]);
	});

	it('promises a reset only when the budget the request met is still running', () => {
		const rules = budgetRules(limits, statuses, () => null, now);
		expect(blockedUntil(rules, new Date('2026-06-15T09:00:00Z'))).toEqual(
			new Date('2026-06-16T00:00:00Z')
		);
		expect(blockedUntil(rules, new Date('2026-06-14T09:00:00Z'))).toBeNull();
	});
});
