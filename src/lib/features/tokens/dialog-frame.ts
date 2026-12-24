/**
 * Classes of the token dialogs. They hang from the top instead of being centred,
 * because their height changes with every tab and a centred one would jump. On a
 * phone they take the whole screen.
 */
const FRAME =
	'top-0 translate-y-0 gap-5 overflow-y-auto max-sm:h-dvh max-sm:max-w-none max-sm:content-start max-sm:rounded-none sm:top-[6vh] sm:max-h-[88vh] sm:rounded-xl';

export const FORM_DIALOG = `${FRAME} sm:max-w-lg`;
/** Wide enough for the code samples. */
export const SECRET_DIALOG = `${FRAME} sm:max-w-2xl`;
