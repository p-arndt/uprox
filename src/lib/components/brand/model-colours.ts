import { brandOf, type Brand } from './model-brand';

/**
 * The first model of a maker has the colour of its logo. Further ones get darker or lighter and
 * turn only within the maker's own band of hues, so that five Claude models still read as Claude.
 * The bands do not overlap.
 */
const FAMILIES: Record<
	Brand,
	{
		hue: [first: number, last: number];
		chroma: [first: number, others: number];
		light: [first: number, last: number];
		dark: [first: number, last: number];
		/** the most two neighbours differ in lightness, so that a small family stays bright */
		step: number;
	}
> = {
	claude: {
		hue: [47, 33],
		chroma: [0.13, 0.115],
		light: [0.68, 0.36],
		dark: [0.8, 0.49],
		step: 0.11
	},
	openai: {
		hue: [215, 172],
		chroma: [0.012, 0.07],
		light: [0.36, 0.72],
		dark: [0.92, 0.52],
		step: 0.13
	},
	gemini: {
		hue: [260, 275],
		chroma: [0.15, 0.13],
		light: [0.56, 0.78],
		dark: [0.69, 0.48],
		step: 0.11
	},
	meta: {
		hue: [145, 128],
		chroma: [0.11, 0.1],
		light: [0.6, 0.78],
		dark: [0.72, 0.5],
		step: 0.1
	},
	other: {
		hue: [300, 322],
		chroma: [0.05, 0.08],
		light: [0.58, 0.74],
		dark: [0.74, 0.52],
		step: 0.1
	}
};
const ORDER = Object.keys(FAMILIES) as Brand[];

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
			const { hue, chroma, light, dark, step: largest } = FAMILIES[brand];
			const gaps = Math.max(1, family.length - 1);
			const angle = hue[0] + ((hue[1] - hue[0]) * place) / gaps;
			const shade = ([first, last]: [number, number]) => {
				const step = Math.min(Math.abs(last - first) / gaps, largest);
				const lightness = first + Math.sign(last - first) * step * place;
				return `oklch(${lightness.toFixed(3)} ${chroma[place ? 1 : 0]} ${angle.toFixed(1)})`;
			};
			return [name, `light-dark(${shade(light)}, ${shade(dark)})`];
		})
	);
}
