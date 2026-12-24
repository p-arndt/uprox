/** Characters a spreadsheet takes as the start of a formula. */
const FORMULA = /^[=+\-@\t\r]/;

/**
 * One line of RFC 4180 CSV. Names of projects and tokens are free text, so one that a
 * spreadsheet would run as a formula gets a leading apostrophe. Numbers pass as they are.
 */
export function csvRow(fields: readonly (string | number)[]): string {
	return fields
		.map((field) => {
			if (typeof field === 'number') return String(field);
			const text = FORMULA.test(field) ? `'${field}` : field;
			return /["\r\n,]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
		})
		.join(',');
}
