// Amber and red are left out: they mean attention and alarm. Neighbouring hues differ in
// lightness too, which is what is left of them for colour-blind readers.
const COLOURS = [
	{ hue: 258, shift: -0.09 },
	{ hue: 292, shift: 0.08 },
	{ hue: 328, shift: -0.05 },
	{ hue: 160, shift: 0.07 },
	{ hue: 192, shift: -0.07 },
	{ hue: 225, shift: 0.09 },
	{ hue: 130, shift: 0.02 }
] as const;
export type ProjectColour = (typeof COLOURS)[number];

export const hashOf = (name: string) =>
	[...name].reduce((h, char) => Math.imul(h ^ char.charCodeAt(0), 16_777_619) >>> 0, 2_166_136_261);

export const projectColour = (name: string): ProjectColour =>
	COLOURS[hashOf(name) % COLOURS.length]!;

/**
 * For names shown together: whoever comes second to a colour gets a free one. Everyone else
 * keeps their own, so a project looks the same on every page unless two of them collide.
 */
export function projectColours(names: readonly string[]): Map<string, ProjectColour> {
	const sorted = [...new Set(names)].sort();
	const owners = new Map<ProjectColour, string>();
	for (const name of sorted) {
		const own = projectColour(name);
		if (!owners.has(own)) owners.set(own, name);
	}
	const free = COLOURS.filter((colour) => !owners.has(colour));
	return new Map(
		sorted.map((name) => {
			const own = projectColour(name);
			return [name, owners.get(own) === name ? own : (free.shift() ?? own)];
		})
	);
}

/** The colour as a bar or a swatch. */
export const projectFill = ({ hue, shift }: ProjectColour) =>
	`light-dark(oklch(${(0.59 + shift).toFixed(2)} 0.095 ${hue}), oklch(${(0.67 + shift).toFixed(2)} 0.095 ${hue}))`;
