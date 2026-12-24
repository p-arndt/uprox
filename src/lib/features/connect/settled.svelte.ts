/**
 * The latest value of something a load streams. Unlike an await block it keeps the
 * old value while a reload is under way, so nothing the reader has set is torn down.
 */
export function settled<T>(source: () => Promise<T> | T | null): { readonly current: T | null } {
	let current = $state.raw<T | null>(null);
	$effect(() => {
		let active = true;
		void Promise.resolve(source()).then((value) => {
			if (active) current = value;
		});
		return () => {
			active = false;
		};
	});
	return {
		get current() {
			return current;
		}
	};
}
