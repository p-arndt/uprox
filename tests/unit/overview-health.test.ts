import { describe, expect, it } from 'vitest';
import { requestStatus, successRate } from '#lib/features/overview/health.ts';

describe('successRate', () => {
	it('counts errors against the requests that reached upstream', () => {
		// 80 attempted, 10 failed
		expect(successRate({ requests: 100, denied: 20, errors: 10 })).toBeCloseTo(0.875);
	});

	it('is null without a request that could succeed or fail', () => {
		expect(successRate({ requests: 0, denied: 0, errors: 0 })).toBeNull();
		expect(successRate({ requests: 4, denied: 4, errors: 0 })).toBeNull();
	});

	it('is 1 when nothing failed', () => {
		expect(successRate({ requests: 5, denied: 0, errors: 0 })).toBe(1);
	});
});

describe('requestStatus', () => {
	it('folds audit statuses into the overview vocabulary', () => {
		expect(requestStatus('ok')).toBe('ok');
		expect(requestStatus('allow')).toBe('ok');
		expect(requestStatus('error')).toBe('error');
		expect(requestStatus('deny')).toBe('denied');
	});
});
