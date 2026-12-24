import { defineEnvVars } from '@sveltejs/kit/env';

/**
 * Every variable the console reads. All are optional here: the module that needs one
 * reports it missing, so that a build works without any.
 */
export const variables = defineEnvVars({
	POSTGRES_HOST: { schema: (input) => input },
	POSTGRES_PORT: { schema: (input) => input },
	POSTGRES_USER: { schema: (input) => input },
	POSTGRES_PASSWORD: { schema: (input) => input },
	POSTGRES_DB: { schema: (input) => input },
	IMPORT_POSTGRES_DB: { schema: (input) => input },
	POSTGRES_POOL_MAX: { schema: (input) => input },
	POSTGRES_STATEMENT_TIMEOUT_MS: { schema: (input) => input },
	EMAIL_AUTH_DISABLED: { schema: (input) => input },
	OIDC_CLIENT_ID: { schema: (input) => input },
	OIDC_CLIENT_SECRET: { schema: (input) => input },
	OIDC_ISSUER: { schema: (input) => input },
	OIDC_SCOPES: { schema: (input) => input },
	OIDC_PROVIDER_NAME: { schema: (input) => input },
	ORIGIN: { schema: (input) => input },
	BETTER_AUTH_SECRET: { schema: (input) => input },
	ENCRYPTION_KEY: { schema: (input) => input },
	ORG_NAME: { schema: (input) => input },
	SMTP_HOST: { schema: (input) => input },
	SMTP_PORT: { schema: (input) => input },
	SMTP_USER: { schema: (input) => input },
	SMTP_PASS: { schema: (input) => input },
	SMTP_FROM: { schema: (input) => input },
	INTERNAL_SECRET: { schema: (input) => input },
	GATEWAY_INTERNAL_URL: { schema: (input) => input },
	PUBLIC_GATEWAY_URL: { public: true, schema: (input) => input }
});
