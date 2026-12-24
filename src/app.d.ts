import type { User, Session } from 'better-auth/minimal';
import type { Access } from '#lib/server/access.ts';

// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		interface Locals {
			user?: User;
			session?: Session;
			/** what the signed-in user may do; set together with `user` */
			access?: Access;
		}

		// interface Error {}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
