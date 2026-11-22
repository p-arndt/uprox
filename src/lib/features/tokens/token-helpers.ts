/** Pure helpers behind the tokens page's project picker. */

/** Must match DEFAULT_PROJECT_NAME on the server (src/lib/server/projects.ts). */
export const DEFAULT_PROJECT_NAME = 'Default';

/**
 * The picker value that files a token in the caller's personal sandbox. It cannot
 * collide with a project id, which are uuids.
 */
export const SANDBOX_CHOICE = 'sandbox';
export const SANDBOX_CHOICE_LABEL = 'My sandbox';

/**
 * Which project the create form starts on: the requested one when it exists,
 * else the real Default project. '' only when Default hasn't been provisioned
 * yet — the server then creates it and assigns the token there. A caller with no
 * team to file under starts on their sandbox instead, when sandboxes are on.
 */
export function initialProjectId(
	projects: { id: string; name: string }[],
	requested?: string | null,
	{ sandbox, teamToken }: { sandbox: boolean; teamToken: boolean } = {
		sandbox: false,
		teamToken: true
	}
): string {
	if (requested === SANDBOX_CHOICE && sandbox) return SANDBOX_CHOICE;
	if (requested && projects.some((s) => s.id === requested)) return requested;
	if (!teamToken && sandbox) return SANDBOX_CHOICE;
	return projects.find((s) => s.name === DEFAULT_PROJECT_NAME)?.id ?? '';
}

/**
 * Expiry options for a sandbox token: the standard choices up to the sandbox
 * lifetime, plus the lifetime itself. "Never" is not offered in a sandbox.
 */
export function sandboxExpiryOptions(
	standard: { value: string; label: string }[],
	ttlDays: number
): { value: string; label: string }[] {
	const within = standard.filter((o) => Number(o.value) > 0 && Number(o.value) < ttlDays);
	return [...within, { value: String(ttlDays), label: `In ${ttlDays} days (sandbox limit)` }];
}

export interface ProjectPickerOption {
	id: string;
	name: string;
	createdAt?: Date | string;
	/** another project has the same name, so the picker must tell them apart */
	duplicate: boolean;
}

/** Projects for the picker: Default first, the rest by name, duplicates flagged. */
export function projectPickerOptions(
	projects: { id: string; name: string; createdAt?: Date | string }[]
): ProjectPickerOption[] {
	const counts = new Map<string, number>();
	for (const s of projects) {
		const key = s.name.toLowerCase();
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	return projects
		.map((s) => ({ ...s, duplicate: (counts.get(s.name.toLowerCase()) ?? 0) > 1 }))
		.sort((a, b) => {
			const aDefault = a.name === DEFAULT_PROJECT_NAME;
			if (aDefault !== (b.name === DEFAULT_PROJECT_NAME)) return aDefault ? -1 : 1;
			return a.name.localeCompare(b.name);
		});
}

/**
 * How long a rotated token's predecessor keeps working, in seconds. Zero revokes it
 * at once. The server accepts only these values, so the UI and the REST API agree.
 */
export const ROTATION_OVERLAP_SECONDS = [0, 3600, 86_400, 604_800] as const;
export type RotationOverlapSeconds = (typeof ROTATION_OVERLAP_SECONDS)[number];

export const ROTATION_OVERLAP_OPTIONS: { value: string; label: string; hint: string }[] = [
	{ value: '0', label: 'None', hint: 'The old token stops working immediately' },
	{ value: '3600', label: '1 hour', hint: 'Time to redeploy clients' },
	{ value: '86400', label: '24 hours', hint: 'Old and new both work for a day' },
	{ value: '604800', label: '7 days', hint: 'For slow rollouts' }
];

/**
 * The project a scope points at when only a team is chosen: its Default project if
 * it has one, else the first project of that team, else undefined.
 */
export function defaultProjectForTeam<
	T extends { id: string; name: string; teamId?: string | null }
>(projects: T[], teamId: string): T | undefined {
	const inTeam = projects.filter((p) => p.teamId === teamId);
	return inTeam.find((p) => p.name === DEFAULT_PROJECT_NAME) ?? inTeam[0];
}
