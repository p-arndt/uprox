import { describe, expect, it } from 'vitest';
import { isNavActive, navItemFor } from '#lib/nav.ts';

describe('nav matching', () => {
	const items = [
		{ href: '/app', exact: true },
		{ href: '/app/projects' },
		{ href: '/app/tokens' }
	] as const;

	it('matches prefix items for detail pages', () => {
		expect(isNavActive('/app/projects/abc', { href: '/app/projects' } as never)).toBe(true);
		expect(navItemFor('/app/tokens/xyz', [...items] as never[])).toEqual({ href: '/app/tokens' });
	});

	it('matches exact items only on the exact path', () => {
		expect(isNavActive('/app/usage', { href: '/app', exact: true } as never)).toBe(false);
		expect(navItemFor('/app', [...items] as never[])).toEqual({ href: '/app', exact: true });
		expect(navItemFor('/elsewhere', [...items] as never[])).toBeUndefined();
	});
});
