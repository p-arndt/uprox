import { defineConfig } from '@playwright/test';
import {
	CONSOLE_ENV,
	CONSOLE_URL,
	GATEWAY_BINARY,
	GATEWAY_ENV,
	GATEWAY_URL,
	MOCK_URL
} from './tests/e2e/env';

const stop = { signal: 'SIGTERM', timeout: 10_000 } as const;

/**
 * The production console and the Go gateway against a fresh Postgres database
 * and a mock provider. Needs Postgres (see tests/e2e/env.ts) and Go.
 */
export default defineConfig({
	testDir: 'tests/e2e',
	testMatch: '**/*.e2e.ts',
	// one installation, one database: the tests run one after another
	fullyParallel: false,
	workers: 1,
	reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
	use: {
		baseURL: CONSOLE_URL,
		trace: 'retain-on-failure'
	},
	projects: [
		// sets the installation up through the UI; everything else builds on that
		{ name: 'first-run', testMatch: 'first-run.e2e.ts' },
		{ name: 'app', testIgnore: 'first-run.e2e.ts', dependencies: ['first-run'] }
	],
	// started in this order: the gateway waits for the schema the console creates
	webServer: [
		{
			command: 'pnpm exec tsx tests/e2e/mock-upstream.ts',
			url: `${MOCK_URL}/v1/models`,
			reuseExistingServer: false,
			gracefulShutdown: stop
		},
		{
			command: 'pnpm exec tsx tests/e2e/prepare-db.ts && pnpm build && exec node build',
			url: `${CONSOLE_URL}/healthz`,
			reuseExistingServer: false,
			timeout: 180_000,
			env: CONSOLE_ENV,
			gracefulShutdown: stop
		},
		{
			command: `cd gateway && go build -o "${GATEWAY_BINARY}" ./cmd/gateway && exec "${GATEWAY_BINARY}"`,
			url: `${GATEWAY_URL}/healthz`,
			reuseExistingServer: false,
			timeout: 180_000,
			env: GATEWAY_ENV,
			gracefulShutdown: stop
		}
	]
});
