/**
 * What a form shows while it is checked, sent and refused: errors under their
 * fields, one message for everything else, and the pending button.
 */
import { m } from '#lib/paraglide/messages.js';
import { applyAction, type ActionResult, type SubmitFunction } from '$app/forms';

type Errors = Record<string, string | undefined>;

interface SubmitOptions {
	/** problems by field name; any problem stops the request */
	validate?: (data: FormData) => Errors;
	/** without it a success updates the page the usual way */
	onSuccess?: (data: Record<string, unknown>) => void | Promise<void>;
}

export class FormState {
	pending = $state(false);
	errors = $state<Errors>({});
	message = $state<string | null>(null);

	/** Starts from the action data of the page, for forms sent without JavaScript. */
	constructor(initial?: { field?: string; message?: string } | null) {
		if (initial?.message) this.#refuse(initial.message, initial.field);
	}

	reset(): void {
		this.errors = {};
		this.message = null;
	}

	/** Shows or clears the problem of one field, e.g. when it loses focus. */
	set(field: string, problem: string | undefined): void {
		this.errors = { ...this.errors, [field]: problem };
	}

	/**
	 * For `oninput` of the form. A problem has to go while its field is being corrected: if it
	 * went on blur, the click on the button below would cause that blur, the line would vanish,
	 * the button would move from under the pointer and the click would be lost.
	 */
	typed = (event: Event): void => {
		const name = (event.target as HTMLInputElement | null)?.name;
		if (name && this.errors[name]) this.set(name, undefined);
	};

	#refuse(message: string, field?: string): void {
		if (field) this.errors = { ...this.errors, [field]: message };
		else this.message = message;
	}

	submit({ validate, onSuccess }: SubmitOptions = {}): SubmitFunction {
		return ({ formData, formElement, cancel }) => {
			if (this.pending) return cancel();
			this.message = null;
			this.errors = validate?.(formData) ?? {};
			if (Object.values(this.errors).some(Boolean)) {
				cancel();
				focusFirst(formElement, this.errors);
				return;
			}
			this.pending = true;
			return async ({ result, update }) => {
				try {
					await this.#finish(result, formElement, update, onSuccess);
				} finally {
					this.pending = false;
				}
			};
		};
	}

	async #finish(
		result: ActionResult,
		form: HTMLFormElement,
		update: (options?: { navigate?: boolean }) => Promise<void>,
		onSuccess: SubmitOptions['onSuccess']
	): Promise<void> {
		if (result.type === 'failure') {
			const { message, field } = result.data ?? {};
			this.#refuse(
				typeof message === 'string' ? message : m.components_did_not_work(),
				typeof field === 'string' ? field : undefined
			);
			focusFirst(form, this.errors);
		} else if (result.type === 'error') {
			this.message =
				result.status === 403 ? m.form_state_not_allowed() : m.components_server_no_answer();
		} else if (result.type === 'success' && onSuccess) {
			await onSuccess(result.data ?? {});
		} else if (result.type === 'redirect') {
			await applyAction(result);
		} else {
			// navigating to the action would drop the query, such as the open tab
			await update({ navigate: false });
		}
	}
}

/** Focuses the first control, in page order, whose field has a problem. */
function focusFirst(form: HTMLFormElement, errors: Errors): void {
	for (const control of form.elements) {
		if (!(control instanceof HTMLElement) || !('name' in control)) continue;
		if (errors[String(control.name)] && control.getAttribute('type') !== 'hidden') {
			control.focus();
			return;
		}
	}
}
