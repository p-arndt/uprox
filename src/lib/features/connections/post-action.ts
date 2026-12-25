import { deserialize, type ActionResult } from '$app/forms';
import { m } from '#lib/paraglide/messages.js';

/**
 * Posts to a form action without a form, for steps that follow each other, such
 * as saving a connection and then testing it.
 */
export async function postAction(
	action: string,
	fields: FormData | Record<string, string>
): Promise<ActionResult> {
	let body = fields as FormData;
	if (!(fields instanceof FormData)) {
		body = new FormData();
		for (const [name, value] of Object.entries(fields)) body.set(name, value);
	}
	try {
		const response = await fetch(action, {
			method: 'POST',
			body,
			headers: { 'x-sveltekit-action': 'true' }
		});
		return deserialize(await response.text());
	} catch {
		return {
			type: 'error',
			error: { status: 503, message: m.connections_server_no_answer() }
		};
	}
}

/** Why an action did not succeed, and the field at fault if there is one. */
export function actionProblem(result: ActionResult): { message: string; field: string | null } {
	if (result.type === 'failure') {
		const { message, field } = result.data ?? {};
		return {
			message: typeof message === 'string' ? message : m.connections_action_failed(),
			field: typeof field === 'string' ? field : null
		};
	}
	if (result.type === 'error' && result.status === 403) {
		return { message: m.connections_no_permission(), field: null };
	}
	return { message: m.connections_server_no_answer(), field: null };
}

/** Moves the focus to the first field that has to be corrected. */
export function focusFirstError(form: HTMLElement | null | undefined): void {
	form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
}
