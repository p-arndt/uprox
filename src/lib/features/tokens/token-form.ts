/** The token form: its choices, and what the closed "Advanced" line says about them. */
import type { SelectOption } from '#lib/components/form/form-options.ts';
import type { LimitsEditorData } from '#lib/features/limits/limits-editor.server.ts';
import type { ParentLimits } from '#lib/features/limits/limit-text.ts';
import type { ConnectOptions } from '#lib/features/connect/connect-options.server.ts';
import { ENDPOINT_BUNDLES, endpointLabel, type EndpointBundleId } from '#lib/scopes.ts';

/** A project the user can create tokens in. */
export interface TokenProject {
	id: string;
	name: string;
	teamId: string;
	teamName: string;
	/** the levels above a new token; null without `limits.write` on the project */
	parents: ParentLimits[] | null;
}

export interface TokenDefaults {
	/** preselected project */
	projectId?: string | null;
	recopyable: boolean;
	/** labels already in use, as suggestions */
	environments: string[];
	/** streamed, because it waits for the gateway */
	connect: Promise<ConnectOptions> | ConnectOptions;
	/** null when the user may set no limits anywhere */
	limits: Promise<LimitsEditorData | null> | null;
}

/** What a create or rotate action hands back, once. */
export interface TokenSecret {
	id: string;
	name: string;
	plaintext: string;
}

export const DEFAULT_ENVIRONMENT = 'production';

export const EXPIRY_OPTIONS: SelectOption[] = [
	{ value: 'never', label: 'Never' },
	{ value: '30', label: '30 days' },
	{ value: '90', label: '90 days' },
	{ value: '365', label: '1 year' },
	{ value: 'date', label: 'On a date…' }
];

export const ENDPOINT_OPTIONS: { value: EndpointBundleId; label: string }[] = [
	...ENDPOINT_BUNDLES.map((b) => ({ value: b.id, label: b.label })),
	{ value: 'custom', label: 'Only selected…' }
];

/** A calendar day as people read it; the day itself has no time zone. */
export function formatDay(isoDay: string): string {
	return new Date(`${isoDay}T00:00:00Z`).toLocaleDateString('en-US', {
		dateStyle: 'medium',
		timeZone: 'UTC'
	});
}

export interface AdvancedValues {
	expires: string;
	/** YYYY-MM-DD, for expires = date */
	expiresOn: string;
	bundle: EndpointBundleId;
	endpoints: readonly string[];
	environment: string;
	/** e.g. "$50 a month" */
	limits: string;
}

function expiryText(v: AdvancedValues): string {
	if (v.expires === 'never') return 'Never expires';
	if (v.expires !== 'date') {
		const label = EXPIRY_OPTIONS.find((o) => o.value === v.expires)?.label ?? `${v.expires} days`;
		return `Expires in ${label}`;
	}
	return v.expiresOn ? `Expires on ${formatDay(v.expiresOn)}` : 'No expiry date chosen';
}

function endpointText(v: AdvancedValues): string {
	if (v.bundle !== 'custom') {
		const label = ENDPOINT_OPTIONS.find((o) => o.value === v.bundle)?.label ?? '';
		return label.toLowerCase();
	}
	if (v.endpoints.length === 0) return 'no endpoint selected';
	return v.endpoints.length <= 2
		? v.endpoints.map((e) => endpointLabel(e).toLowerCase()).join(' and ')
		: `${v.endpoints.length} endpoints`;
}

/** Names every setting the closed section holds, so it hides nothing. */
export const advancedSummary = (v: AdvancedValues): string =>
	[
		expiryText(v),
		endpointText(v),
		v.environment.trim() || DEFAULT_ENVIRONMENT,
		v.limits.charAt(0).toLowerCase() + v.limits.slice(1)
	].join(', ');

/** The levels a token takes its limits from, for people who cannot set any. */
export const limitLevels = (showTeams: boolean): string =>
	showTeams ? 'the project, its team and the organization' : 'the project and the organization';
