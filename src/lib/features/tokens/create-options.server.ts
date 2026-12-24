/** Everything the "New token" form needs, for any page that shows it. */
import { streamedConnectOptions } from '$lib/features/connect/connect-options.server';
import { limitsEditorData, type LimitsEditorData } from '$lib/features/limits/limits-editor.server';
import { parentLookup } from '$lib/features/projects/limit-parents.server';
import type { Access } from '$lib/server/access';
import { logError } from '$lib/server/log';
import { listProjects } from '$lib/server/projects';
import { getSettings } from '$lib/server/settings';
import { listTokens } from '$lib/server/tokens';
import { DEFAULT_ENVIRONMENT, type TokenDefaults, type TokenProject } from './token-form';

/** Never rejects: without it the form still creates a token, just without limits. */
function editorData(access: Access): Promise<LimitsEditorData | null> {
	return limitsEditorData(access, { type: 'token', id: null }).catch((err: unknown) => {
		logError('tokens: loading the limits editor failed', err);
		return null;
	});
}

export async function tokenCreateOptions(
	access: Access,
	/** environments of tokens the caller has loaded anyway */
	tokens?: readonly { environment: string }[]
): Promise<{ projects: TokenProject[]; defaults: TokenDefaults }> {
	const [visible, settings, lookup, known] = await Promise.all([
		listProjects(access),
		getSettings(),
		parentLookup(access),
		tokens ?? listTokens(access)
	]);
	const projects = visible.flatMap((p): TokenProject[] => {
		const scope = { type: 'project', projectId: p.id, teamId: p.teamId } as const;
		if (!access.can('tokens.write.own', scope) && !access.can('tokens.write.any', scope)) return [];
		return [
			{
				id: p.id,
				name: p.name,
				teamId: p.teamId,
				teamName: p.teamName,
				parents: access.can('limits.write', scope) ? lookup.ofToken(p) : null
			}
		];
	});
	const environments = [...new Set([DEFAULT_ENVIRONMENT, ...known.map((t) => t.environment)])];
	return {
		projects,
		defaults: {
			recopyable: settings.tokensRecopyableDefault,
			environments,
			connect: streamedConnectOptions(access),
			limits: projects.some((p) => p.parents) ? editorData(access) : null
		}
	};
}
