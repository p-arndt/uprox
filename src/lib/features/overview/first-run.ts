/** Which step of the first run is open. */
import { m } from '#lib/paraglide/messages.js';

export type FirstRunStep = 1 | 2 | 3;

export function currentStep(ready: { connection: boolean; token: boolean }): FirstRunStep {
	if (!ready.connection) return 1;
	return ready.token ? 3 : 2;
}

/** What the closed first step says. The count is null while the gateway has not listed any. */
export function connectedText(labels: readonly string[], models: number | null): string {
	const [first = '', ...others] = labels;
	const shown = models?.toLocaleString('en-US') ?? '';
	if (others.length) {
		return models === null
			? m.overview_connected_more({ first, count: others.length })
			: m.overview_connected_more_models({ first, count: others.length, models, shown });
	}
	return models === null
		? m.overview_connected({ first })
		: m.overview_connected_models({ first, models, shown });
}
