# Design plan after review (2026-11-14)

Source: design review by Fable on the live app, v0.29 + redesign foundations. This file is
the brief for the next work packages.

## Diagnosis

The fonts are only part of the problem. The Overview mockup feels designed because of its
composition: a large greeting, a 58px hero number, tiles of unequal size, a sidebar without
group labels, and a scope switcher. The real pages put the same fonts into the stock shadcn
dashboard skeleton:

- **Sidebar and top bar.** The sidebar is the shadcn `sidebar-07` block: group labels, a
  filled "blob" active state that reads as muddy olive in dark mode, and a user card with an
  email in the footer. The avatar and the theme toggle each appear twice, once in the sidebar
  and once in the top bar.
- **Page names.** Every page name appears three times (nav label, breadcrumb, H1), and the
  three don't agree.
- **Stat cards.** Four equal stat cards with uppercase labels that only count the table rows
  below them.
- **Tables.** Tall rows, stacked badges, pencil and trash icon buttons, raw dates. Table
  wrappers don't match the tile surface.
- **Radius.** No rule: buttons, inputs, tables and tiles each use a different radius.
- **Color.** Violet still leads the charts (`--series-1`). Lime is used on so many surfaces
  that the primary call to action stops standing out.

## Typography

Martian Mono stays and gets promoted. It is set at `font-stretch: 87.5%` and used for every
figure, timestamp, ID, kbd and count.

The display and UI faces are replaced. The owner picks one option (see the type specimen in
chat):

- **A:** Funnel Display (titles at weight 600, -0.02em; hero numbers at weight 500) plus Funnel
  Sans for the UI (13/14px, weights 400–600).
- **B:** Schibsted Grotesk as the only family: titles at weight 800, -0.035em; UI at 13/14px.

## Shell (`src/routes/app/+layout.svelte`)

- **Sidebar.** Width 15rem. No group labels; groups are separated by hairlines.
- **Nav items.** 32px tall, 13px text, icons with a 1.75 stroke.
- **Active item.** A faint foreground wash, a lime icon and a 3px lime rail on the left edge,
  echoing the logo's stem.
- **Counts.** Item counts on the right, set in mono.
- **Footer.** A budget meter tile, then one row with the avatar, name and version.
- **Top bar.** 48px tall, no blur. The scope-switcher slot sits on the left. The breadcrumb
  shows only on detail pages. Search is a field on the right. The avatar and theme toggle are
  removed (the sidebar account menu owns them).
- **Radius rule.** Controls use `rounded-lg`. Tiles and tables use `rounded-2xl`. Full pills
  are only for status chips and delta pills.

## Page system

- **Page header.**
  - Titles match the nav labels.
  - Titles are 26px, with a one-line description.
  - An optional mono `meta` line (for example `8 tokens · 8 active · 0 revoked`) replaces the
    count-only stat rows.
- **Stats.**
  - One tile with divided cells instead of equal boxes.
  - Labels in sentence case.
  - The first cell is double width.
  - Delta pills never wrap.
- **`data-table` utility.** Defined in `layout.css` and targets shadcn `data-slot`s from a
  wrapper, so `ui/` stays untouched.
  - The table sits on a tile surface.
  - Header rows are 36px with 11px muted labels.
  - Body rows are 44px.
  - Numerics are right-aligned and set in mono.
  - Status shows as a dot plus a word.
  - Row actions go in one `…` menu.
  - Dates are relative, with the absolute date in `title`.
- **Toolbar.**
  - One row.
  - Search is a fixed-width field.
  - Filters are 32px selects with a muted prefix.
  - A mono count sits on the right.
- **Empty states.**
  - A left-aligned tile with a display headline, one sentence and the primary action.
  - A mono snippet sits next to them.

## Work packages

WP1 lands first; WP2–WP8 then run in parallel. Each package ends with `pnpm check`, `pnpm lint`
and the unit tests.

| WP                  | Files                                                                           | Done when                                                                                                                                                               |
| ------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Foundations       | `package.json`, `layout.css`, `TOKENS.md`                                       | Fonts swapped; `display-type` redefined; `data-table` utility exists; mono set to 87.5% width; dark `--brand-soft` is `oklch(0.27 0.05 h)`; stale violet comments fixed |
| 2 Shell             | `src/routes/app/+layout.svelte`, nav tests                                      | Shell section above implemented, including collapsed mode                                                                                                               |
| 3 Layout components | `src/lib/components/layout/*`                                                   | 26px title; `meta` snippet; no uppercase labels; new empty state                                                                                                        |
| 4 Tokens            | `src/routes/app/tokens/**`                                                      | Stat row removed; toolbar is one row; 44px rows; endpoints in a popover; `--success` replaces the hard-coded emerald                                                    |
| 5 Projects          | `src/routes/app/services/**`                                                    | H1 "Projects"; `data-table`; `…` menu; relative dates                                                                                                                   |
| 6 Costs             | `src/routes/app/usage/+page.svelte`, `usage-headline`, `usage-analysis-toolbar` | H1 "Costs"; four KPIs; Spend cell double width; nothing wraps                                                                                                           |
| 7 Other tables      | Audit, members, pricing (one agent each)                                        | `data-table` applied; mono numerics                                                                                                                                     |
| 8 Auth              | `auth-shell.svelte`                                                             | Wordmark in the new display face                                                                                                                                        |

Separate task: move `--series-1` off violet. The series slot order is the color-blind-safety
mechanism, so this needs a dataviz re-validation pass.

## Shell v2: floating dock (decided 2026-11-15)

The owner rejected the shadcn sidebar even after restyling. The shell no longer uses
`#lib/components/ui/sidebar/index.ts` at all; it is a custom layout built from
`src/lib/components/shell/*`.

- **Canvas:** the page background shows around every floating element.
- **Dock:**
  - Placement and size: fixed left, `top/bottom/left: 12px`, `width: 60px`.
  - Surface: `rounded-[20px] bg-card border` with the dark top highlight of `tile`.
  - Contents from top to bottom:
    - LogoMark `size-7` (links to `/app`)
    - one icon per nav section: Monitor, Build, Platform, Workspace
    - spacer
    - Settings
    - initials avatar, which opens the account menu (theme, sign out, version)
- **Dock items:**
  - Size: 40px squircles (`rounded-[13px]`), icon `size-[18px]`, stroke 1.75.
  - Inactive: `text-muted-foreground`, hover `bg-foreground/[0.06] text-foreground`.
  - Active: `bg-brand text-brand-foreground`, with a 4px `brand/12%` ring.
  - Tooltip on the right with the section name.
  - An amber 6px dot when the section needs attention (Build: tokens expiring within 7 days).
- **Panel:**
  - Placement and size: next to the dock (`left: 84px`), same floating style, `width: 216px`,
    `rounded-[18px]`.
  - Header: the section name in `font-display display-type text-lg`.
  - Items: links, `h-9 rounded-xl px-3 text-[13.5px]`, with mono counts on the right.
    - Active: `bg-foreground/[0.07] font-semibold`, count in `text-brand-strong`.
  - Build section only: a "Projects" sub-list (up to 5 project names, mono-free, muted) under
    the items.
  - Bottom: the instance budget meter tile.
- **Collapsing:**
  - The panel collapses (button plus ⌘B) so only the dock remains.
  - State is kept in a cookie so SSR renders it right.
- **Content:**
  - Offset by the dock, plus the panel when it is open.
  - Top bar inside the content column: `h-14`, transparent, no border.
    - Left: breadcrumb on detail pages, with the scope-switcher slot.
    - Right: search field (⌘K).
  - Content max width 1440px.
- **Mobile (< md):**
  - The dock becomes a floating pill bar at the bottom center with the section icons.
  - Tapping a section opens a bottom sheet with its items.
  - No panel.
- **Accessibility:**
  - Every panel item is a link whose accessible name is its label (e2e tests click links by name).
  - Section buttons have `aria-label` and `aria-current` when active.
  - The search keeps `aria-label="Jump to a page"`.

## Shell v3: dock with flyouts (decided 2026-11-15)

The fixed panel from v2 wasted space (two links over the full height). It is removed.

- **Dock:** stays as in v2, 60px wide and floating.
  - Sections: Monitor (Overview, Requests, Costs), Build (Projects, Tokens, Connect) and
    Platform (Models, Providers, Templates).
  - The gear at the bottom is the Workspace entry (Settings, Members).
  - Then the avatar.
- **Flyout:** clicking a dock icon (or Enter/Space on it) opens a floating menu right next to it.
  - Build it on ui/popover, `side="right"`, `align="start"`, 8px offset.
  - Surface: `rounded-[16px] bg-popover border`, about 220px wide, `p-1.5`.
  - Contents:
    - the section name in `font-display display-type text-base`
    - item links (`h-9 rounded-xl px-3 text-[13.5px]`, with mono counts; the active item uses
      `bg-foreground/[0.07] font-semibold`)
    - for Build only, a "Busiest this month" list of up to 5 projects
  - It closes on navigation, Esc and outside click.
  - Hover opens it after 120ms on pointer devices; a click toggles it.
- **Active state:** the dock icon of the current section stays lime. The top bar shows the
  section and page as a breadcrumb (`Build / Projects`, plus the entity on detail pages), with
  the scope-switcher slot after it.
- **Budget:** moves into the avatar menu as a small meter row. When an instance budget exists,
  a thin progress ring sits around the avatar (lime; amber above the alert threshold).
- **Content:** offset by the dock only (84px). The panel cookie and ⌘B are removed.
- **Mobile:** unchanged from v2 (bottom pill dock plus sheet). Sections are Monitor, Build,
  Platform and Workspace.
- **Accessibility:**
  - Dock icons are buttons with `aria-haspopup="menu"`, `aria-expanded` and `aria-label`, and
    `aria-current` on the active section.
  - Flyout items are links named by their label.
  - The ⌘K palette still lists every page.
