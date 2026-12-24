/** The language tab a reader picked last, kept across pages and visits. */
import { CLAUDE_CODE } from './snippets';

const KEY = 'uprox.snippet-language';

class RememberedLanguage {
	/** for the formats an OpenAI client speaks */
	general = $state('curl');
	/** Messages leads with Claude Code until the reader picks something else there */
	messages = $state(CLAUDE_CODE);

	restore() {
		try {
			const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
			if (typeof saved !== 'object' || saved === null) return;
			if ('general' in saved && typeof saved.general === 'string') this.general = saved.general;
			if ('messages' in saved && typeof saved.messages === 'string') this.messages = saved.messages;
		} catch {
			// blocked or damaged storage only costs the reader one click
		}
	}

	pick(format: 'general' | 'messages', language: string) {
		this[format] = language;
		try {
			localStorage.setItem(KEY, JSON.stringify({ general: this.general, messages: this.messages }));
		} catch {
			// see restore
		}
	}
}

export const language = new RememberedLanguage();
