import { defineEnvVars } from '@sveltejs/kit/env';

// Unset variables stay `undefined`. Callers rely on that (better-auth's baseURL and
// secret fallbacks, `??` defaults), and an empty-string fallback would silently change it.
const optional = { schema: (input: string | undefined) => input };

export const variables = defineEnvVars({
	ORG_NAME: optional,
	EMAIL_AUTH_DISABLED: optional,
	OIDC_CLIENT_ID: optional,
	OIDC_CLIENT_SECRET: optional,
	OIDC_ISSUER: optional,
	OIDC_SCOPES: optional,
	OIDC_PROVIDER_NAME: optional,
	ORIGIN: optional,
	BETTER_AUTH_SECRET: optional,
	ENCRYPTION_KEY: optional,
	SMTP_HOST: optional,
	SMTP_PORT: optional,
	SMTP_USER: optional,
	SMTP_PASS: optional,
	SMTP_FROM: optional,
	POSTGRES_HOST: optional,
	POSTGRES_PORT: optional,
	POSTGRES_USER: optional,
	POSTGRES_PASSWORD: optional,
	POSTGRES_DB: optional,
	POSTGRES_POOL_MAX: optional,
	POSTGRES_STATEMENT_TIMEOUT_MS: optional
});
