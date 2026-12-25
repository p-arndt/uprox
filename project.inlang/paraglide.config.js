import { defineConfig } from '@inlang/paraglide-js';

// Read by the Vite plugin and by `pnpm i18n`, so both write the same output.
export default defineConfig({
	outdir: './src/lib/paraglide',
	strategy: ['cookie', 'preferredLanguage', 'baseLocale'],
	cookieName: 'uprox_locale',
	cookieSameSite: 'lax',
	emitTsDeclarations: true
});
