/**
 * Keeps a dialog open until a secret that will never be shown again was copied.
 * Leaving by accident would cost the user the token.
 */
export class SecretGuard {
	/** a secret is on screen that exists nowhere else */
	holding = $state(false);
	/** see TokenCreated */
	reminders = $state(0);

	hold = (recopyable: boolean): void => {
		this.holding = !recopyable;
	};

	release = (): void => {
		this.holding = false;
	};

	/** For Escape and clicks outside. */
	block = (event: Event): void => {
		if (!this.holding) return;
		event.preventDefault();
		this.reminders++;
	};
}
