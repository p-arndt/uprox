/** Browsers read a backslash as a slash and skip control characters, so "/\\host" leaves the site. */
const UNSAFE = /[\\\p{Cc}]/u;

/** The path to return to after signing in, or /app when it could lead to another site. */
export function localPath(target: string | null | undefined): string {
	if (!target || !target.startsWith('/') || target.startsWith('//') || UNSAFE.test(target)) {
		return '/app';
	}
	return target;
}
