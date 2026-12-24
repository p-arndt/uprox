import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGatewayProbe, type GatewayState } from '#lib/features/shell/gateway-state.server.ts';
import { visibleSections } from '#lib/nav.ts';

vi.mock('#lib/server/gateway-client.ts', () => ({ gatewayModels: vi.fn() }));

afterEach(() => vi.useRealTimers());

describe('gateway probe', () => {
	it('asks once for concurrent pages and caches the answer', async () => {
		const probe = vi.fn(async (): Promise<GatewayState> => 'ok');
		const state = createGatewayProbe(probe, () => 0);
		await Promise.all([state(), state()]);
		await state();
		expect(probe).toHaveBeenCalledTimes(1);
	});

	it('does not hold a page up for a gateway that hangs', async () => {
		vi.useFakeTimers();
		const state = createGatewayProbe(() => new Promise(() => {}));
		const answer = state();
		await vi.advanceTimersByTimeAsync(300);
		await expect(answer).resolves.toBe('ok');
	});

	it('reports a failure and soon notices the recovery', async () => {
		let time = 0;
		const probe = vi
			.fn<() => Promise<GatewayState>>()
			.mockRejectedValueOnce(new Error('refused'))
			.mockResolvedValue('ok');
		const state = createGatewayProbe(probe, () => time);
		expect(await state()).toBe('unavailable');
		time = 1_500;
		expect(await state()).toBe('ok');
	});
});

describe('navigation', () => {
	const labels = (permissions: string[], showTeams = true) =>
		visibleSections({ permissions: permissions.map((permission) => ({ permission })), showTeams })
			.flatMap((s) => s.items)
			.map((i) => i.label);

	it('opens settings to whoever may set limits', () => {
		expect(labels(['limits.write'])).toContain('Settings');
		expect(labels(['usage.read'])).not.toContain('Settings');
	});

	it('offers no action the user may not take', () => {
		expect(labels(['tokens.read'])).not.toContain('New token');
		expect(labels(['tokens.write.own'])).toContain('New token');
	});

	it('hides teams while there is only one', () => {
		expect(labels(['teams.write'], false)).not.toContain('Teams');
	});
});
