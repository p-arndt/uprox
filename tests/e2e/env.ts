/**
 * Everything the suite's processes and tests agree on. Nothing is read from
 * `.env`: it describes a developer's own installation, which tests must not touch.
 */
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const port = (offset: number) => Number(process.env.E2E_PORT ?? 5301) + offset;

export const CONSOLE_URL = `http://127.0.0.1:${port(0)}`;
export const CONSOLE_PORT = port(0);
export const GATEWAY_URL = `http://127.0.0.1:${port(1)}`;
export const GATEWAY_PORT = port(1);
export const INTERNAL_PORT = port(2);
export const MOCK_PORT = port(3);
export const MOCK_URL = `http://127.0.0.1:${MOCK_PORT}`;

export const DATABASE = {
	host: process.env.POSTGRES_HOST ?? '127.0.0.1',
	port: Number(process.env.POSTGRES_PORT ?? 5432),
	user: process.env.POSTGRES_USER ?? 'uprox',
	password: process.env.POSTGRES_PASSWORD ?? 'uprox',
	/** dropped and recreated by every run, hence the required prefix */
	name: process.env.E2E_DB ?? 'e2e_uprox'
};

export const GATEWAY_BINARY = join(tmpdir(), `uprox-e2e-gateway-${GATEWAY_PORT}`);

/** Outside the source tree; the first-run test writes it and the others sign in with it. */
export const OWNER_STATE = 'test-results/e2e-state/owner.json';

const serviceEnv = {
	POSTGRES_HOST: DATABASE.host,
	POSTGRES_PORT: String(DATABASE.port),
	POSTGRES_USER: DATABASE.user,
	POSTGRES_PASSWORD: DATABASE.password,
	POSTGRES_DB: DATABASE.name,
	POSTGRES_SSLMODE: 'disable',
	// throwaway keys for a database that lives as long as one run
	ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
	INTERNAL_SECRET: 'e2e-internal-secret-0123456789abcdef'
};

export const CONSOLE_ENV = {
	...serviceEnv,
	HOST: '127.0.0.1',
	PORT: String(CONSOLE_PORT),
	ORIGIN: CONSOLE_URL,
	BETTER_AUTH_SECRET: 'e2e-auth-secret-0123456789abcdef0123456789',
	PUBLIC_GATEWAY_URL: GATEWAY_URL,
	GATEWAY_INTERNAL_URL: `http://127.0.0.1:${INTERNAL_PORT}`,
	EMAIL_AUTH_DISABLED: 'false',
	ADDRESS_HEADER: '',
	// empty, so that no mail or sign-in request leaves the machine
	SMTP_HOST: '',
	OIDC_ISSUER: '',
	OIDC_CLIENT_ID: '',
	OIDC_CLIENT_SECRET: '',
	PRICE_SYNC: 'off'
};

export const GATEWAY_ENV = {
	...serviceEnv,
	LISTEN_ADDR: `127.0.0.1:${GATEWAY_PORT}`,
	INTERNAL_ADDR: `127.0.0.1:${INTERNAL_PORT}`,
	BLOCK_PRIVATE_UPSTREAMS: 'false',
	TRUSTED_PROXIES: '',
	LOG_LEVEL: 'warn',
	SHUTDOWN_DELAY: '0',
	SHUTDOWN_TIMEOUT: '2'
};
