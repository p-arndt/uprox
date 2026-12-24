import { resolve } from '$app/paths';
import type { TestOutcome } from './connections';
import { actionProblem, postAction } from './post-action';

/** Has the gateway call the provider with the stored key. */
export async function testConnection(id: string): Promise<TestOutcome> {
	const result = await postAction(`${resolve('/app/connections')}?/test`, { id });
	if (result.type === 'success' && result.data) return result.data.outcome as TestOutcome;
	return { status: 'untested', reason: actionProblem(result).message };
}
