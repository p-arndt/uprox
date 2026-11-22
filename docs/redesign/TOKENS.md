# Redesign design tokens (checkpoint 1)

The single source for the redesign foundations. `src/routes/layout.css` implements these
values; mockups in `docs/redesign/` copy them verbatim.

## Fonts

All three are OFL-1.1, bundled via Fontsource so the app never calls a font CDN. The owner
rejected Inter, Manrope and the serif/sans pairing as generic, and chose option A (Funnel
Display for titles and hero numbers, Funnel Sans for the UI, Martian Mono promoted).

- Display: **Funnel Display Variable** (`@fontsource-variable/funnel-display/wght.css`, weights
  300-800, no width axis). Titles, the wordmark, hero numbers and empty-state headlines. Set
  the face with `font-display`; the `display-type` utility sets weight 600 and `-0.02em`
  tracking for titles, and `display-number` sets weight 500, `-0.03em` and tabular figures
  for hero numbers.
- UI: **Funnel Sans Variable** (`@fontsource-variable/funnel-sans/wght.css`, weights 300-800).
  Body text 14px, dense UI 13px, weights 400-600. No OpenType stylistic set is enabled: the
  font was not checked for a stylistic set worth the extra request.
- Mono: **Martian Mono Variable** (`@fontsource-variable/martian-mono/wdth.css`), set at
  `font-stretch: 87.5%` and `-0.01em` tracking on every `font-mono`, `code`, `kbd` and `samp`.
  Used for every figure, timestamp, ID, count and kbd. The `mono-data` utility sets the same
  look at 12px with tabular figures for table and KPI numbers.

## Utilities

- `tile`: the bento surface (`rounded-2xl`, `border`, `bg-card`, dark top highlight).
- `display-type`: title weight and tracking; combine with `font-display`.
- `display-number`: hero figures in Funnel Display.
- `mono-data`: table and KPI figures in Martian Mono.
- `data-table`: wrapper for a shadcn `Table`. It applies the tile surface and styles the table
  through its `data-slot` attributes, so `ui/` stays untouched. Header rows are 36px with 11px
  muted labels; body rows are 44px with a hairline top border and a 3% foreground hover. Mark
  numeric cells with `data-numeric` to right-align them in mono.

## Brand accent: lime

The owner chose lime green (2026-11-14). Every brand color reads from one hue, so the
hue can still be tuned in one place:

- `--brand-h: 128`
- light: `--brand: oklch(0.87 0.2 var(--brand-h))` (fill), `--brand-strong: oklch(0.6 0.17 calc(var(--brand-h) + 6))` (lines, rings and focus on light surfaces, where bright lime lacks contrast), `--brand-soft: oklch(0.96 0.06 var(--brand-h))`, `--brand-ink: oklch(0.42 0.11 var(--brand-h))`
- dark: `--brand: oklch(0.89 0.21 var(--brand-h))`, `--brand-strong: var(--brand)`, `--brand-soft: oklch(0.27 0.05 var(--brand-h))`, `--brand-ink: oklch(0.9 0.16 var(--brand-h))`
- `--brand-foreground: oklch(0.24 0.05 var(--brand-h))`: ink text on a lime fill, in both modes

`--primary` is the lime fill with `--brand-foreground` text, so primary buttons are lime in
both modes.

## Neutrals (warm)

| Token                   | Light                   | Dark                     |
| ----------------------- | ----------------------- | ------------------------ |
| `--background` (canvas) | `oklch(0.975 0.006 75)` | `oklch(0.175 0.006 60)`  |
| `--card` (tile)         | `oklch(0.995 0.003 75)` | `oklch(0.215 0.007 60)`  |
| `--popover`             | `oklch(0.995 0.003 75)` | `oklch(0.24 0.008 60)`   |
| `--foreground`          | `oklch(0.22 0.012 60)`  | `oklch(0.95 0.008 75)`   |
| `--muted`               | `oklch(0.955 0.008 75)` | `oklch(0.26 0.008 60)`   |
| `--muted-foreground`    | `oklch(0.52 0.015 60)`  | `oklch(0.7 0.012 70)`    |
| `--border`              | `oklch(0.91 0.01 70)`   | `oklch(1 0.02 70 / 9%)`  |
| `--input`               | `oklch(0.89 0.012 70)`  | `oklch(1 0.02 70 / 14%)` |
| `--sidebar`             | `oklch(0.965 0.008 75)` | `oklch(0.155 0.006 60)`  |

Selected nav item and `--accent` use `--brand-soft` / `--brand-ink`. `--ring` is `--brand-strong`.

Status: success `oklch(0.68 0.14 155)`, warning `oklch(0.78 0.14 80)`, danger `oklch(0.62 0.2 27)`
(dark: success `oklch(0.75 0.13 155)`, warning `oklch(0.82 0.13 80)`, danger `oklch(0.7 0.18 25)`).

## Shape and depth

- `--radius: 0.75rem`. Bento tiles use 16px (`rounded-2xl`).
- Light: tiles have a 1px border, no shadow.
- Dark: tiles have a 1px border plus a faint top highlight `inset 0 1px 0 oklch(1 0 0 / 4%)`.
- Canvas is flat (no dotted grid).
- Radius rule: controls (buttons, inputs, selects) use `rounded-lg`. Tiles and tables use
  `rounded-2xl`. Full pills are only for status chips and delta pills.

## Chart series

The eight `--series-*` hues stay as they are for now (they are colour-blind validated in slot
order). They get re-validated against the new surfaces once the accent is final.
