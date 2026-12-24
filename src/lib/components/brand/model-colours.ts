import { brandOf, type Brand } from './model-brand';

/**
 * The first model of a maker has the colour of its logo. Each further one moves on in hue as
 * well as in lightness: shades of a single hue are hard to tell apart and dull to look at.
 */
const FAMILIES: Record<
	Brand,
	{
		hue: number;
		turn: number;
		chroma: [first: number, others: number];
		light: [first: number, last: number];
		dark: [first: number, last: number];
		/** the most two neighbours differ in lightness, so that a small family stays bright */
		step: number;
	}
> = {
	claude: {
		hue: 47,
		turn: -29,
		chroma: [0.13, 0.13],
		light: [0.68, 0.42],
		dark: [0.79, 0.52],
		step: 0.07
	},
	openai: {
		hue: 250,
		turn: -34,
		chroma: [0.012, 0.06],
		light: [0.36, 0.72],
		dark: [0.9, 0.55],
		step: 0.15
	},
	gemini: {
		hue: 260,
		turn: -17,
		chroma: [0.15, 0.12],
		light: [0.56, 0.78],
		dark: [0.69, 0.5],
		step: 0.09
	},
	meta: {
		hue: 145,
		turn: -18,
		chroma: [0.11, 0.09],
		light: [0.6, 0.78],
		dark: [0.72, 0.5],
		step: 0.09
	},
	other: {
		hue: 300,
		turn: 22,
		chroma: [0.05, 0.07],
		light: [0.58, 0.74],
		dark: [0.74, 0.52],
		step: 0.08
	}
};
const ORDER = Object.keys(FAMILIES) as Brand[];
/** The most a family turns in all, so that a large one does not run into the next. */
const WIDEST_TURN = 130;

/** Models of one maker next to each other, in an order that new figures do not change. */
export function byBrand(a: string, b: string): number {
	return (
		ORDER.indexOf(brandOf(a)) - ORDER.indexOf(brandOf(b)) ||
		b.localeCompare(a, 'en', { numeric: true })
	);
}

/** A CSS colour for each model name, for bars and swatches that stand next to each other. */
export function modelColours(names: readonly string[]): Map<string, string> {
	const sorted = [...new Set(names)].sort(byBrand);
	return new Map(
		sorted.map((name) => {
			const brand = brandOf(name);
			const family = sorted.filter((other) => brandOf(other) === brand);
			const place = family.indexOf(name);
			const { hue, turn, chroma, light, dark, step: largest } = FAMILIES[brand];
			const gaps = Math.max(1, family.length - 1);
			const angle = Math.sign(turn) * Math.min(Math.abs(turn), WIDEST_TURN / gaps);
			const shade = ([first, last]: [number, number]) => {
				const step = Math.min(Math.abs(last - first) / gaps, largest);
				const lightness = first + Math.sign(last - first) * step * place;
				return `oklch(${lightness.toFixed(3)} ${chroma[place ? 1 : 0]} ${((hue + angle * place + 360) % 360).toFixed(1)})`;
			};
			return [name, `light-dark(${shade(light)}, ${shade(dark)})`];
		})
	);
}
