import { describe, expect, it } from 'vitest';
import {
	DOCK_SECTIONS,
	NAV_ITEMS,
	NAV_SECTIONS,
	WORKSPACE_SECTION,
	navSectionFor
} from '#lib/nav.ts';

describe('nav sections', () => {
	it('opens the dock with the monitor section: overview, requests and costs', () => {
		expect(DOCK_SECTIONS[0]?.label).toBe('Monitor');
		expect(DOCK_SECTIONS[0]?.items.map((i) => [i.label, i.href])).toEqual([
			['Overview', '/app'],
			['Requests', '/app/audit'],
			['Costs', '/app/usage']
		]);
	});

	it('lists the build pages in setup order', () => {
		const build = DOCK_SECTIONS.find((s) => s.label === 'Build');
		expect(build?.items.map((i) => [i.label, i.href])).toEqual([
			['Projects', '/app/projects'],
			['Tokens', '/app/tokens'],
			['Connect', '/app/connect'],
			['Playground', '/app/playground']
		]);
	});

	it('groups the platform pages in the dock', () => {
		const platform = DOCK_SECTIONS.find((s) => s.label === 'Platform');
		expect(platform?.items.map((i) => [i.label, i.href])).toEqual([
			['Models', '/app/models'],
			['Providers', '/app/providers'],
			['Templates', '/app/templates']
		]);
	});

	it('binds the workspace section to the gear, holding members, teams and settings', () => {
		expect(WORKSPACE_SECTION.label).toBe('Workspace');
		expect(WORKSPACE_SECTION.items.map((i) => [i.label, i.href])).toEqual([
			['Members', '/app/members'],
			['Teams', '/app/teams'],
			['Settings', '/app/settings']
		]);
	});

	it('keeps the workspace out of the dock sections but in the full list', () => {
		expect(DOCK_SECTIONS).not.toContain(WORKSPACE_SECTION);
		expect(NAV_SECTIONS).toEqual([...DOCK_SECTIONS, WORKSPACE_SECTION]);
	});

	it('gives every section a dock icon', () => {
		for (const section of NAV_SECTIONS) {
			expect(section.icon).toBeTruthy();
		}
	});

	it('links every item to a unique href and gives it an icon', () => {
		const hrefs = NAV_ITEMS.map((i) => i.href);
		expect(new Set(hrefs).size).toBe(hrefs.length);
		for (const item of NAV_ITEMS) {
			expect(item.icon).toBeTruthy();
		}
	});

	it('matches the overview exactly so it does not light up on every page', () => {
		expect(NAV_ITEMS.find((i) => i.href === '/app')?.exact).toBe(true);
	});

	it('shows the live project and token counts on the matching items only', () => {
		const counted = NAV_ITEMS.filter((i) => i.count).map((i) => [i.href, i.count]);
		expect(counted).toEqual([
			['/app/projects', 'projects'],
			['/app/tokens', 'tokens']
		]);
	});
});

describe('navSectionFor', () => {
	it('places a detail page under the section of its list', () => {
		expect(navSectionFor('/app/projects/abc')?.label).toBe('Build');
		expect(navSectionFor('/app/tokens/xyz')?.label).toBe('Build');
	});

	it('keeps the overview exact so it does not claim every page', () => {
		expect(navSectionFor('/app')?.label).toBe('Monitor');
		expect(navSectionFor('/app/usage')?.label).toBe('Monitor');
	});

	it('puts members and settings in the workspace section, lighting the gear', () => {
		expect(navSectionFor('/app/settings')?.label).toBe('Workspace');
		expect(navSectionFor('/app/members')?.label).toBe('Workspace');
	});

	it('returns undefined for a path outside the nav', () => {
		expect(navSectionFor('/elsewhere')).toBeUndefined();
	});
});
