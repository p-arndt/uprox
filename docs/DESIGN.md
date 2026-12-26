# Console design

Follow this literally. Every primitive in every state: run `pnpm dev` and open
`/design` (dev only). A full page in the shell: `/design?shell=owner`, `viewer` or `down`.

## The idea

**One bright sheet on a quiet frame.** Navigation sits on a tinted frame, the work sits on one
clean sheet. The sheet is the only container: content is placed on it with type, space and
hairlines, not in cards. What moves through the gateway (traffic, money, access) is the only thing
that gets weight and colour: one large figure, its chart, then the table that explains it.

Why: people open this console to answer "what is it costing, is it working, who may use it". A page
of equal boxes makes them search.

## Colour roles

Defined in `src/routes/layout.css`. Use the utility, never a hex value or a Tailwind palette colour.

| Role          | Utility                                   | Use                                             |
| ------------- | ----------------------------------------- | ----------------------------------------------- |
| Frame         | `bg-sidebar`, `bg-field`                  | navigation only                                 |
| Sheet         | `bg-background`                           | the page                                        |
| Raised        | `bg-raised`, `bg-popover`                 | fields, menus, dialogs, code                    |
| Wash          | `bg-muted`                                | hover, selected row, info notice                |
| Ink, soft ink | `text-foreground`, `-muted-foreground`    | content; labels and secondary facts             |
| Rule, edge    | `border`, `border-edge`                   | dividers; outline of a form control (3:1)       |
| Action        | `bg-primary`, `text-primary`              | primary button, focus, current page, usage bars |
| Good          | `text-good`                               | status mark only                                |
| Attention     | `text-attention-ink`, `bg-attention-wash` | will become a problem                           |
| Alarm         | `text-alarm`, `bg-alarm-wash`             | is a problem; destructive actions               |

Amber and red mean attention and alarm, nowhere anything else. Every status has a shape and a word
too (`StatusMark`): check, triangle, crossed circle, slashed circle, dashed circle, info. No coloured
dots. The shell says nothing about a gateway that works; `GatewayNotice` appears when it does not.

**Models and projects** have colours of their own, from `src/lib/components/brand/`. `modelColours`
starts each maker at the colour of its logo and keeps its further models inside the maker's own band of
hues, so all Claude models stay orange to terracotta; `projectColours` gives each project the colour of
its mark. The rest is `--series-other`. Always write a legend.

**Other charts:** `--series-1` to `--series-8`, then `--series-other`. Assign in slot order, largest first:
neighbours were validated for protan, deutan and tritan vision in both themes, and all have 3:1 on
the sheet. Never reorder, never use more than eight. Always write a legend.

## Marks

A mark helps to find a row. It stands left of the written name and never replaces it.

- `ModelMark`: the maker's logo on a quiet tile, for a model name or a provider id. A neutral box when the
  maker is unknown.
- `ProjectMark`: folded from triangles, derived from the name, muted on purpose.
  Pass `colour` from `projectColours` where several projects stand together.
- `PersonMark`: initials in a circle, coloured by the name. People are round, projects square.
- `TeamMark`: a tile with the marks of up to four of the team's projects.
- Sizes: `size-5` beside one line, `size-7` in dense rows, `size-8` in the usage tables, `size-10` or `size-11` in lists whose names are
  `text-base`, `size-9` to `size-12` in a `PageHeader`.

## Type

Instrument Sans for everything, Geist Mono for what is copied character by character: token prefixes,
slugs, URLs, code, names to call a model by. Not for figures or labels; model and alias names in lists
and charts are labels. Weights 400, 500 and 600.

| Size                     | Use                                                                                      |
| ------------------------ | ---------------------------------------------------------------------------------------- |
| 48px medium              | the chosen figure of the overview, nowhere else                                          |
| `text-3xl` 34px semibold | the one lead figure (`StatLine` sets it), the figures of the usage page where it is wide |
| `text-2xl` 26px semibold | page title (`PageHeader`), the figures of the usage page                                 |
| `text-xl` 21px medium    | supporting figures                                                                       |
| `text-lg` semibold       | section title (`Section`), the main figure of a row                                      |
| `text-base` 16px         | dialog title (semibold), names in lists (medium)                                         |
| `text-sm` 13.5px         | default for all text; medium for names and labels                                        |
| `text-xs` 12px           | notes under a figure, second line in a table row                                         |

Sentence case everywhere, no all caps, no letterspacing. Figures: right-aligned in columns, with
fixed decimals (`<Money digits={2} />`). `tabular-nums` marks them, but `layout.css` switches the tabular
digits off: those of Instrument Sans have other shapes and look like a second font.

## Space and shape

- `PageShell` puts 40px between blocks; 20px inside forms (`gap-5`); 8px between buttons.
- Widths: every page has the same frame of 100rem, centred, so large screens have their free room on
  both sides and the left edge stays put between pages. `narrow` is for a plain form alone on a page.
- Radius: 8px controls and menus (`rounded-lg`), 12px dialogs (`rounded-xl`). Nothing larger.
- Shadow only on things that float. Motion only answers an action, 150ms or less.

## Page recipe

```svelte
<PageShell>
	<PageHeader title="Tokens">
		{#snippet action()}<Button>New token</Button>{/snippet}
	</PageHeader>
	<StatLine
		stats={[
			{ label: 'Spend this month', value: formatUsd(spend), change: 12.4, changeTone: 'cost' }
		]}
	/>
	<DataTable
		caption="Tokens"
		{columns}
		{rows}
		rowKey={(t) => t.id}
		rowHref={(t) => resolve(`/app/tokens/${t.id}`)}
	>
		{#snippet actions(t)}<RowMenu name={t.name} actions={actionsFor(t)} />{/snippet}
		{#snippet empty()}<EmptyState title="No tokens yet" description="…">
				<Button>New token</Button>
			</EmptyState>{/snippet}
	</DataTable>
</PageShell>
```

## Component rules

- **One primary button per screen.** Everything else is `outline` or `ghost`. The label is the verb and
  the object, and stays the same in the dialog and the toast: "Delete token", "Token deleted".
- **DataTable:** the first column names the row. It stacks below `collapse` (sm, md, lg). Style a cell for
  the stacked layout with the `rows:` variant, e.g. `rows:hidden`. With `rowHref`, other controls in a
  row need `relative z-10`. Set `tall` for two-line rows so loading does not shift.
- **Forms:** every control sits in a `FormField`; spread its snippet argument. Errors say how to fix it.
  Optional limits go into `DisclosureSection` with a summary. Submit with `SubmitButton`.

```svelte
<FormField label="Name" error={form?.errors?.name}>
	{#snippet children(control)}<Input {...control} name="name" bind:value={name} />{/snippet}
</FormField>
```

- **Raised, not outlined:** `outline` buttons are raised with a faint border by themselves, so give them no border
  class. The search and the selects above a list take the class `toolbar-control` for the same look, and are as wide
  as their text; `SearchInput` has it already. Only the fields of a form keep the hard `border-edge`.
- **Focus:** the blue mark shows only while someone moves with Tab. Never remove it for them.
- **Filters:** everything that narrows by a name goes into one `FilterMenu`, and each filter that is set shows as a
  `FilterChip`.
- **Choice:** up to about 10 options `SelectField`, more `Combobox`, several `MultiSelect`. Never `<select>`.
- **Danger:** `ConfirmDialog` with the object's name in the title. Add `confirmName` when running clients
  break. Actions return `fail(400, { message })`; the dialog stays open and shows it.
- **States:** loading keeps the layout (`loading`, `SkeletonLines`), empty offers the action, everything else
  is a `PageState`: `error`, `forbidden`, `gateway`, `not-found`. `Notice` for something true about the page,
  a toast for the result of an action.
- **Hidden, not disabled:** leave out what the user may not do.

## Do not

- Put content in cards, or repeat a row of equal stat boxes. Use `StatLine`, `Section` and tables.
  The usage page is the one with a row of equal figures, because there they are compared with each
  other: columns between hairlines, no boxes.
- Add gradients, blur, glow, emoji, sparkle icons, icons in tinted squares (marks are not icons), badges for plain facts,
  middle dots between facts, or a subtitle that repeats the title.
- Move anything that nobody touched. The entry pages are the exception, see below.
- Edit `src/lib/components/ui/`. Pass classes, or change a token.

## Entry pages

Sign-in, setup, invitation and the password pages share `AuthShell`. Its sheet stands where the gateway
stands: routes come in from project marks and leave to the logos of the makers (`GatewayRoutes`), and
now and then a request travels along them in the colour of its mark. While a form is being sent, all
routes carry one. The marks have no names and no figures, because nobody is signed in yet.

- One entrance on load, then only the requests move. "Pause animation" stops them, and with reduced
  motion there are none.
- Below `lg` the sheet fills the page and the routes are left out. A page that reports a failure passes `still`.
