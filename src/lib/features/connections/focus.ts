import type { Attachment } from 'svelte/attachments';

/**
 * Focuses an element when it appears. A dialog that swaps its content removes
 * the focused button, and the focus would otherwise fall back to the page.
 */
export const focusOnMount: Attachment<HTMLElement> = (node) => {
	node.focus();
};

/** The same for the first field of a form. */
export const focusFirstField: Attachment<HTMLElement> = (node) => {
	node.querySelector<HTMLElement>('input:not([type="hidden"]), button')?.focus();
};
