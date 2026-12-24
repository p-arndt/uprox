import type { Snippet } from 'svelte';

export interface Column<T> {
	key: string;
	label: string;
	/** plain value; use `cell` for anything with markup */
	text?: (row: T) => string | number | null | undefined;
	cell?: Snippet<[T]>;
	/** right-aligned with tabular figures */
	numeric?: boolean;
	sortable?: boolean;
	/** width and visibility classes for header and cells, e.g. 'w-40' or 'rows:hidden' */
	class?: string;
}

export interface Sort {
	key: string;
	dir: 'asc' | 'desc';
}
