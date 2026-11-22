/**
 * The reply renderer's only job is to make code blocks and paragraphs readable.
 * Everything else stays plain text, so model output can never inject markup.
 */
export type ReplyBlock =
	{ kind: 'paragraph'; text: string } | { kind: 'code'; lang: string; text: string };

export function replyBlocks(source: string): ReplyBlock[] {
	const blocks: ReplyBlock[] = [];
	const lines = source.replace(/\r\n/g, '\n').split('\n');
	let paragraph: string[] = [];
	let code: { lang: string; lines: string[] } | null = null;

	const flushParagraph = () => {
		const text = paragraph.join('\n').trim();
		if (text) blocks.push({ kind: 'paragraph', text });
		paragraph = [];
	};

	for (const line of lines) {
		if (code) {
			if (line.trimStart().startsWith('```')) {
				blocks.push({ kind: 'code', lang: code.lang, text: code.lines.join('\n') });
				code = null;
			} else {
				code.lines.push(line);
			}
			continue;
		}
		const fence = /^\s*```\s*([\w+-]*)/.exec(line);
		if (fence) {
			flushParagraph();
			code = { lang: fence[1] ?? '', lines: [] };
		} else if (line.trim() === '') {
			flushParagraph();
		} else {
			paragraph.push(line);
		}
	}
	// an unclosed fence is still code while the reply streams in
	if (code) blocks.push({ kind: 'code', lang: code.lang, text: code.lines.join('\n') });
	flushParagraph();
	return blocks;
}

/** A paragraph split into plain and `inline code` runs, for rendering. */
export function inlineRuns(text: string): { code: boolean; text: string }[] {
	return text
		.split('`')
		.map((text, i) => ({ code: i % 2 === 1, text }))
		.filter((run) => run.text !== '');
}
