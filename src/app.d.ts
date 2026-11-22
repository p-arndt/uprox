import type { User, Session } from 'better-auth/minimal';
import type { Actor } from './lib/permissions.ts';

// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		interface Locals {
			user?: User;
			session?: Session;
			/** the caller's access context, resolved once per request by getOrgContext */
			actor?: Actor | null;
		}

		// interface Error {}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
