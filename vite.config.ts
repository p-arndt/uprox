import adapter from '@sveltejs/adapter-node';
import tailwindcss from '@tailwindcss/vite';
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import { sveltekit } from '@sveltejs/kit/vite';

// SvelteKit snapshots the environment when this config loads, before any
// Vitest setup file runs, so test defaults must be seeded here. They let unit and
// PGlite tests run without a real `.env` (e.g. in CI) and never apply to dev or
// build. The DB values are placeholders: `db` only connects when a query runs,
// and the db project swaps it for PGlite.
if (process.env.VITEST) {
	process.env.ENCRYPTION_KEY ??= Buffer.alloc(32).toString('base64');
	process.env.POSTGRES_HOST ??= 'localhost';
	process.env.POSTGRES_PORT ??= '5432';
	process.env.POSTGRES_USER ??= 'uprox';
	process.env.POSTGRES_PASSWORD ??= 'uprox';
	process.env.POSTGRES_DB ??= 'uprox_test';
	// Not a default: a developer's .env must not make the tests send mail.
	process.env.SMTP_HOST = '';
}

// Traefik routes these paths to the Go gateway in production.
const gateway = process.env.GATEWAY_URL ?? 'http://127.0.0.1:8080';
const proxy = { '^/v1(beta)?/': { target: gateway, changeOrigin: false } };

export default defineConfig({
	plugins: [
		tailwindcss(),
		paraglideVitePlugin({ project: './project.inlang' }),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter()
		})
	],
	server: { proxy },
	preview: { proxy },
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'client',
					browser: {
						enabled: true,
						provider: playwright(),
						instances: [{ browser: 'chromium', headless: true }]
					},
					include: ['tests/unit/**/*.svelte.{test,spec}.{js,ts}'],
					exclude: ['src/lib/server/**']
				}
			},

			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['tests/unit/**/*.{test,spec}.{js,ts}'],
					exclude: ['tests/unit/**/*.svelte.{test,spec}.{js,ts}']
				}
			},

			{
				// Real SQL against in-process PGlite with all migrations applied.
				// Run with `pnpm test:db`; see tests/setup/db.ts.
				extends: './vite.config.ts',
				test: {
					name: 'db',
					environment: 'node',
					setupFiles: ['./tests/setup/db.ts'],
					include: ['tests/db/**/*.test.ts'],
					// PGlite boot + migrations take a moment per test file
					hookTimeout: 30_000,
					testTimeout: 30_000
				}
			}
		]
	}
});
