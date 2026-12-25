/**
 * Errors in a form that is safe to log. A failed query carries its parameters in
 * the message, and those include session tokens and invitation ids, both of which
 * work as credentials. Nothing may print an unknown error directly.
 */

/** Postgres quotes values in its messages and details; these fields name the problem without. */
const DATABASE_FIELDS = ['code', 'table_name', 'column_name', 'constraint_name'] as const;

const isDatabaseError = (err: Error) =>
	'params' in err || 'query' in err || ('severity' in err && 'code' in err);

/** Free text with what may hold a credential taken out. */
export function safeText(text: string): string {
	return text
		.replace(/Failed query:[\s\S]*/, 'Failed query')
		.replace(/\/invite\/[^/\s?"']+/g, '/invite/[id]')
		.replace(/\/reset\/[^/\s?"']+/g, '/reset/[token]');
}

function headline(err: Error): string {
	const fields = isDatabaseError(err)
		? DATABASE_FIELDS.flatMap((key) => {
				const value = (err as unknown as Record<string, unknown>)[key];
				return typeof value === 'string' ? [`${key}=${value}`] : [];
			})
		: [safeText(err.message), 'code' in err ? `(${String(err.code)})` : ''];
	return [err.name, ...fields].filter(Boolean).join(' ');
}

/** The call sites only: the stack starts with the message, which has to go. */
function frames(err: Error): string {
	const at = err.stack?.indexOf(err.message) ?? -1;
	if (!err.stack || at < 0) return '';
	const lines = err.stack.slice(at + err.message.length).split('\n');
	return lines
		.filter((line) => /^\s+at /.test(line))
		.map((line) => `\n${line}`)
		.join('');
}

/** Name, cause and stack of an error, without any query parameter. */
export function describeError(err: unknown): string {
	if (!(err instanceof Error)) return `a thrown ${err === null ? 'null' : typeof err}`;
	const chain: string[] = [];
	const seen = new Set<unknown>();
	for (let e: unknown = err; e instanceof Error && !seen.has(e); e = e.cause) {
		seen.add(e);
		chain.push(headline(e));
	}
	return chain.join(', caused by ') + frames(err);
}

export function logError(context: string, err: unknown): void {
	console.error(`${context}: ${describeError(err)}`);
}
