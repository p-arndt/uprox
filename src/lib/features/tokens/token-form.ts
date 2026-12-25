/** The token form: its choices, and what the closed "Advanced" line says about them. */
import type { SelectOption } from '#lib/components/form/form-options.ts';
import type { LimitsEditorData } from '#lib/features/limits/limits-editor.server.ts';
import type { ParentLimits } from '#lib/features/limits/limit-text.ts';
import type { ConnectOptions } from '#lib/features/connect/connect-options.server.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import { ENDPOINT_BUNDLES, ENDPOINT_INFO, isEndpoint, type EndpointBundleId } from '#lib/scopes.ts';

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

export const expiryOptions = (): SelectOption[] => [
	{ value: 'never', label: m.tokens_expiry_never() },
	{ value: '30', label: m.tokens_expiry_days({ count: 30 }) },
	{ value: '90', label: m.tokens_expiry_days({ count: 90 }) },
	{ value: '365', label: m.tokens_expiry_year() },
	{ value: 'date', label: m.tokens_expiry_date() }
];

export const endpointOptions = (): { value: EndpointBundleId; label: string }[] => [
	...ENDPOINT_BUNDLES.map((b) => ({ value: b.id, label: b.label() })),
	{ value: 'custom', label: m.tokens_endpoints_only_selected() }
];

/** A calendar day as people read it; the day itself has no time zone. */
export function formatDay(isoDay: string): string {
	return new Date(`${isoDay}T00:00:00Z`).toLocaleDateString(getLocale(), {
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
	if (v.expires === 'never') return m.tokens_expiry_never_expires();
	if (v.expires !== 'date') {
		const period =
			expiryOptions().find((o) => o.value === v.expires)?.label ??
			m.tokens_expiry_days({ count: Number(v.expires) });
		return m.tokens_expires_in({ period });
	}
	return v.expiresOn
		? m.tokens_expires_on({ day: formatDay(v.expiresOn) })
		: m.tokens_expiry_no_date();
}

function endpointText(v: AdvancedValues): string {
	if (v.bundle !== 'custom') {
		return ENDPOINT_BUNDLES.find((b) => b.id === v.bundle)?.inline() ?? '';
	}
	if (v.endpoints.length === 0) return m.tokens_no_endpoint_selected();
	if (v.endpoints.length > 2) return m.tokens_endpoints_count({ count: v.endpoints.length });
	const [first = '', second = ''] = v.endpoints.map((e) =>
		isEndpoint(e) ? ENDPOINT_INFO[e].inline() : e
	);
	return v.endpoints.length === 1 ? first : m.tokens_endpoints_two({ first, second });
}

/** Names every setting the closed section holds, so it hides nothing. */
export const advancedSummary = (v: AdvancedValues): string =>
	[
		expiryText(v),
		endpointText(v),
		v.environment.trim() || DEFAULT_ENVIRONMENT,
		v.limits === m.limits_summary_none() ? m.limits_summary_none_inline() : v.limits
	].join(', ');

/** The levels a token takes its limits from, for people who cannot set any. */
export const limitLevels = (showTeams: boolean): string =>
	showTeams ? m.tokens_limit_levels_team() : m.tokens_limit_levels_plain();
