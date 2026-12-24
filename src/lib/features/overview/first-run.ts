/** Which step of the first run is open. */
export type FirstRunStep = 1 | 2 | 3;

export function currentStep(ready: { connection: boolean; token: boolean }): FirstRunStep {
	if (!ready.connection) return 1;
	return ready.token ? 3 : 2;
}

/** What the closed first step says. The count is null while the gateway has not listed any. */
export function connectedText(labels: readonly string[], models: number | null): string {
	const [first, ...others] = labels;
	const names = others.length
		? `${first} and ${others.length} more connected`
		: `${first} connected`;
	if (models === null) return names;
	return `${names}, ${models.toLocaleString('en-US')} ${models === 1 ? 'model' : 'models'}`;
}
