import { beforeNavigate } from '$app/navigation';
import { untrack } from 'svelte';

/** Plain values only: a draft has to compare with `!==` against the loaded settings. */
export type DraftValues = Record<string, string | boolean>;

/**
 * The unsaved edits of one settings section. `values` is what the fields show
 * and `baseline` is what the server holds; `dirty` is true while they differ.
 * Numeric fields stay strings here so an unchanged "10" never looks edited.
 */
export function settingsDraft<T extends DraftValues>(baseline: () => T) {
	const values = $state<T>({ ...untrack(baseline) });

	const dirty = $derived(
		(Object.keys(values) as (keyof T)[]).some((key) => values[key] !== baseline()[key])
	);

	function reset() {
		Object.assign(values, baseline());
	}

	// Leaving the section drops the edits, so ask first. Sub-nav clicks go
	// through here too. A reload or closed tab ('leave') cannot show a confirm
	// from here; the save bar's beforeunload handler covers that case.
	beforeNavigate(({ cancel, type }) => {
		if (type === 'leave') return;
		if (dirty && !confirm('Leave this section? Your unsaved changes will be lost.')) cancel();
	});

	return {
		values,
		get dirty() {
			return dirty;
		},
		reset
	};
}
