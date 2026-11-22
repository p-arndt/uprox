# uprox redesign: concept

Status: draft from the design interview on 2026-11-14. Baseline is v0.29.0.

## 1. Decisions

| Topic                    | Decision                                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| Audience                 | Platform/DevOps admins, developers who use tokens, small teams and mid-sized companies                             |
| Problems to fix          | generic look, unclear navigation, hard-to-read data, clumsy flows (all four)                                       |
| Scope                    | rethink everything: IA, navigation, pages, components, identity                                                    |
| Visual direction         | modern and premium, not boring. A mix of "warm craft" (E) and "vivid bento" (F). **Not** monochrome                |
| Must-have style elements | serif display face for page titles and hero numbers, bento overview, human-language insights                       |
| Color mode               | follows the system. Light and dark are equally polished; the dark mode has to look great                           |
| Identity                 | new logo, wordmark, palette and type. Name stays `uprox`. Accent color still open, chosen after logo drafts        |
| Start page               | new Overview (bento), not Cost analysis                                                                            |
| Hierarchy                | Org → Team → Project → Environment → Token, plus one personal Sandbox per user                                     |
| Presets                  | templates in the background. Limits are set where they apply; inheritance is shown visually                        |
| Roles                    | Org admin, Team admin, Member                                                                                      |
| Developer view           | self-service: my projects, my sandbox, my usage. Admin areas are hidden, not shown as "view only"                  |
| New features             | Playground (chat with model choice, side-by-side model compare), Model catalog                                     |
| Request bodies           | metadata only by default; storing prompts and responses is opt-in per project/environment, with a retention period |
| Mobile                   | readable on mobile (Overview, Costs, Requests); configuration may stay desktop-first                               |
| Rollout                  | one large redesign branch, released as a major version                                                             |

## 2. What is wrong today (observed on v0.29)

- **Identity:** gray shadcn defaults plus an AI-violet accent. The logo sits small on a white square. Nothing says "uprox".
- **Navigation:** ten flat items in four groups. The real relationships (provider → service → token → preset) are invisible, and the user has to rebuild them in their head.
- **Landing:** `/app` lands on Cost analysis. It is one very long page: KPI row, budget headroom, chart, then five tabs at the bottom (Breakdown, What changed, Composition, Model efficiency, Token meters). The good analysis is hidden below the fold.
- **KPI cards:** six equal cards. "vs previous period" wraps onto two lines, and every card weighs the same, whether it shows spend or cache rate.
- **Tables:**
  - The Tokens table stacks four endpoint badges per row, so rows are about 80px tall and the page is mostly badges.
  - The Services list shows no usage or spend.
  - The Audit log is a wide table with eight-plus columns and no detail panel.
- **Inconsistent layout:** Connect and Settings are narrow and centered; every other page is full width.
- **Settings:** a long form with a separate Save button on each card.
- **Effective settings** on the service detail page is a good idea (where each value comes from), but it is a plain text list.

What to keep: the ⌘K palette, URL-driven filters on Cost analysis, group-by and filter chips, delta pills and sparklines, and the "effective settings" provenance logic.

## 3. Information architecture

### 3.1 Hierarchy

```
Org                        instance budget, provider keys, SSO, model prices
├─ Team                    team budget, team admins            (one hidden "Default" team until a second exists)
│  └─ Project              was "Service"; type tag app/agent/workload stays
│     └─ Environment       production (default), staging, dev, ... ; own budget/limits, body logging opt-in
│        └─ Token          revocable machine token; may narrow limits further
└─ Sandbox (per user)      created automatically; small budget (default $10/mo); tokens expire after 7 days by default
```

- **Limits are inherited** as Org → Team → Project → Environment → Token. Each level can only narrow what it inherits. A "limits" panel shows the whole chain, with the source of each value and how much headroom is left at each level (this is the `effective-config` logic made visual).
- **Presets become templates:** "Apply template" fills in the limits form on any level. Nothing stays linked afterwards, so editing a template no longer changes things silently. Open question: keep an optional "linked" mode for large organisations? (see §9)
- **Test tokens** go into the creator's Sandbox. A token in a sandbox can be "promoted" into a real project environment.
- **Provider keys** stay at org level. An environment can pin a preferred key, for example its own Azure resource.

### 3.2 Scope switcher

The top bar holds a breadcrumb-style switcher: `[Team ▾] / [Project ▾] / [Environment ▾]`. Each part is optional; "All" is the default.

- **Scoped pages** filter to the current scope: Overview, Requests, Costs, Tokens, Playground.
- **Org-global pages** ignore the scope: Providers, Models, Members, Settings.
- The scope lives in the URL (`?team=&project=&env=`), so a scoped view can be shared.
- Members only see their own teams in the switcher, plus their Sandbox.

### 3.3 Navigation

```
[uprox]  [Team ▾] / [Project ▾] / [Env ▾]                 ⌘K   (bell)  (avatar)

Sidebar
  Overview
  Requests          (was Audit log; gateway traffic only)
  Costs             (was Cost analysis)
  Playground
  ─────────
  Projects          (list in scope; a project page is the hub)
  Tokens
  ─────────
  Models            (catalog; absorbs Model prices)
  Providers
  ─────────
  Team / Members
  Settings          (org settings, audit trail of admin actions, SSO)
```

- **Connect** is no longer a page. Its content moves into the token-created dialog, the project hub ("Connect" tab) and the empty states.
- **Admin actions** (who created or revoked what) move out of the request log into Settings → Activity.
- **Developer view:** for a Member, the sidebar is reduced to Overview, Requests, Costs, Playground, Projects, Tokens and Models. Items they may not use are hidden, not marked "view only".

### 3.4 Command palette (⌘K)

Search entities as well as pages: projects, tokens (by name or prefix), models, request IDs. Add actions too: "New token in sandbox", "Rotate token…", "Open playground with gpt-5.5".

## 4. Pages

### 4.1 Overview (bento)

The layout is a grid of tiles of different sizes, not equal stat cards. Each tile leads somewhere.

- **Hero tile (2×2): spend this month.** The number is set in the serif display face, with a burn-up line against the budget pace, a dashed forecast, and the line "Forecast $131 by Dec 1 · 77% of budget".
- **Requests and health:** request volume sparkline, success rate, and p95 latency.
- **Insights tile:** two or three sentences in human language, built from data we already have:
  - "Caching saved you $18.40 this month" (from `savedUsd`)
  - "long-context-research drove 51% of spend"
  - "gpt-5.5-pro costs 8× more per request than gpt-5.6-terra for similar token counts"
  - "Spend is up 37% vs last month, mostly docs-indexer"
- **Needs attention:** tokens expiring soon, budgets above 80%, provider keys failing their test, error spikes. When everything is fine, show one calm line instead.
- **Top projects:** name, spend share bar, trend.
- **Model mix:** stacked bar or ring of spend by model, with at most five segments plus "other".
- **Live tail teaser:** the last five requests, linking to Requests.
- **First run (empty instance):** the bento shows the setup checklist instead: connect provider → create project → issue token → first request. It includes a live "waiting for first request…" state that flips when traffic arrives.

### 4.2 Requests (log + detail drawer)

- **Volume chart** on top, with errors in a second color. Drag across it to zoom the time range.
- **Table:** compact rows with Time, Status, Project/Env, Token, Model, Usage, Cost and Duration.
  - Usage is one cell, `1.7K → 233`. Hover splits it into input, cached, cache write and output.
- **Live toggle:** new rows slide in at the top.
- **Filters:** status class, model, provider, project, token, cost, latency. All filters and the selected row live in the URL.
- **Detail drawer** (opens from the right, keeps the list visible):
  - status, policy decision (allowed, denied by which rule at which level)
  - token breakdown, cost calculation (rate card line)
  - cache hit or miss, latency, upstream attempts
  - when body logging is on: prompt and response as a thread, plus a raw JSON tab
- **Mobile:** each row collapses into a card; the drawer becomes a full-screen sheet.

### 4.3 Costs

Today's Cost analysis, reorganised:

- **Sticky toolbar:** range, group by, filters.
- **KPI row:** four tiles, not six. Spend, requests, tokens and cache savings are prominent; latency moves to Requests.
- **Main chart:** stacked by the group-by dimension, with a toggle for spend, requests or tokens.
  - New mode: tokens stacked by type (input, cached, cache write, output). This is the honest view of where the money goes.
- **Tabs move up** directly under the chart: Breakdown · What changed · Composition · Efficiency · Budgets.
- **Budgets view:** every budget in scope across all levels, each with an "$x of $y · %" bar, its reset cadence, and a forecast.

### 4.4 Project hub

The header shows the project name (serif), its team, a type tag, and an environment pill switcher. Tabs:

- **Overview:** spend sparkline, budget bar, recent requests, tokens.
- **Tokens:** this environment's tokens.
- **Limits:** the inheritance chain from §3.1, and "Apply template".
- **Connect:** base URL and snippets per SDK, with the environment's tokens preselected.
- **Settings:** body logging, retention, preferred provider key, members.

### 4.5 Tokens

- **Lean rows:**
  - name, masked prefix with copy, scope (Team / Project / Env as a breadcrumb), expiry
  - last used, as relative time plus a 7-day sparkline
  - status
  - Endpoint access becomes a single compact summary, e.g. "4 endpoints" with a popover, instead of stacked badges.
- **Create flow:**
  - Pick the scope; it defaults to the current scope, or the Sandbox when nothing is selected.
  - Optional limits.
  - The secret is shown once, together with the Connect snippets.
- **Row menu:** Rotate (with an overlap window), Revoke, and "View requests" (Requests filtered to this token).

### 4.6 Playground

- **Chat:** pick a model (from the catalog, only models the scope allows) and stream the reply. Each reply shows input/output tokens, cost and latency.
- **Compare:** the same prompt sent to two or three models side by side, each showing the reply, cost, time to first token and total time. A "cheapest" or "fastest" marker goes on the winner.
- **How it runs:** requests go through the gateway as the user's Sandbox, so they show up in Requests and Costs and respect the sandbox budget.

### 4.7 Models (catalog)

This page replaces Model prices.

- **Each model:** provider, context window, price per 1M tokens (input, cached, output, long-context tier), usage in scope, and availability (provider key configured or not).
- **Filters:** provider, price band, "used by us".
- **Model detail:** price history and overrides (today's pricing table), which projects use the model, and "Open in playground".

### 4.8 Providers

- **Provider cards:** logo, keys, health (last test result and error rate in the last 24h), and traffic share.
- **Adding a provider:** the dialog shows provider logos.
- Keep Test and Rotate inline.

### 4.9 Team and members

- **Teams list:** each team with its members, projects and budget.
- **Members:** invitations stay, plus one role per member: Org admin, Team admin or Member.

### 4.10 Settings

Split into sections with a left sub-nav: General, Access and security, Budgets and alerts, Caching, SSO, Activity (the admin audit trail).

Save model: one sticky "Unsaved changes · Save / Discard" bar instead of a Save button on each card.

### 4.11 Notifications and alerts

What exists today:

- Email budget alerts. They are opt-in in Settings and need SMTP.
- They fire when a service or the whole instance crosses a percentage threshold (80% by default) or its ceiling.
- They go to owners/admins plus one optional extra address.
- A ledger stops the same alert from being re-sent within one window.

The redesign extends this into a notification system:

- **Notification center:** the bell in the top bar holds an in-app inbox with read/unread state. The "Needs attention" tile on the Overview reads from the same events.
- **More events:**
  - budget threshold at any level of the hierarchy (team, project, environment, token)
  - token expiring soon, and unused tokens
  - provider key test failing, or a burst of upstream auth errors
  - error rate or p95 latency spikes
  - new member joined
- **Channels:** in-app (always), email (SMTP), and a generic webhook with presets for Slack, Teams and Discord.
- **Who gets what:** org admins choose the defaults per event. Team admins receive their team's events. Members receive events for their own tokens and sandbox.
- **Settings → Notifications:** a matrix of events × channels, test-send per channel, and quiet de-duplication (today's ledger, generalised).

## 5. Visual language

Mood: premium, warm, alive. Think "a well-made instrument", not "a terminal" and not "an AI landing page".

### 5.1 Typography

- **Display:** a serif. Candidates are Instrument Serif, Fraunces or Newsreader. Use it for page titles, hero numbers on Overview and Costs, and empty-state headlines. Never for tables or controls.
- **UI:** a characterful grotesque. Candidates are Bricolage Grotesque, Geist, Manrope or Inter Display. Use tabular figures for every number in tables and KPIs.
- **Mono:** only for token prefixes, IDs and code snippets.

### 5.2 Color

- **Neutrals are warm, not blue-gray:**
  - light: off-white canvas (stone/paper) with white cards
  - dark: warm charcoal (around `#151311`), not pure black, with surfaces separated by lightness steps and hairline borders
- **Brand accent:** one, chosen with the logo (§6). It is used for primary actions, focus, the selected nav item and the hero chart line.
- **Data palette:** five or six categorical hues, saturated enough to be fun (F) and balanced for both modes. Validate them with the `dataviz` skill's validator.
- **Status colors** are reserved for meaning:
  - green: ok
  - amber: approaching a limit
  - red: blocked or error
- **Dark mode is designed, not inverted.** Every token has its own dark value. Charts get slightly lighter strokes and gradient area fills that fade to the surface color.

### 5.3 Surfaces and shape

- **Bento tiles:** 16px radius, generous padding, subtle 1px borders.
  - Light: no shadows.
  - Dark: a faint inner top highlight, for depth without glow.
- **Tables:** inside a tile, with 40px rows and a hover row highlight. Rows open drawers; they do not navigate away.
- **Tags and chips:** soft tinted backgrounds, text in the same hue.

### 5.4 Charts

- Area and line charts get gradient fills, rounded line joins and a crosshair tooltip that lists every series.
- Stacked bars get 2px gaps and rounded tops.
- A budget forecast is a dashed line, and the projected overrun is shaded.
- Show at most five categories plus "other".
- Empty data gets an empty state with a quickstart snippet, never an empty axis.

### 5.5 Motion

- Short and purposeful: 150–220ms ease-out.
- Numbers count up on first load only.
- Live-tail rows slide in; drawers slide.
- Respect `prefers-reduced-motion`.

### 5.6 Voice

- Human, short, specific: "Caching saved you $18.40", "Budget resets in 15 days", "This token hasn't been used in 30 days, revoke it?"
- No "successfully" and no exclamation marks.

## 6. Identity

**Decided (2026-11-14):** the "merging routes" u (round 1, direction B) with a lime stem. Mark: `src/lib/components/brand/logo-mark.svelte`; drafts: `docs/redesign/identity/`. Wordmark set in Instrument Serif.

- Name stays `uprox`.
- **Deliverable:** 3–4 logo directions (mark plus wordmark). Each one is shown in light and dark, as a favicon, in the sidebar and on the login screen, and paired with a candidate accent color.
- **Ideas to explore:**
  - "up" + proxy: an arrow or route passing through a gate
  - a relay or switch mark
  - a monogram "u" built from two routes merging into one
- The accent color is decided after the logo drafts.
- **Login, setup and invite screens** become the brand moment: the serif headline and the logo mark, on a calm canvas.

## 7. Data model and backend impact

- New tables: `team`, `team_member` (role per team), `environment`.
- Rename `service` to `project` (UI and API). Keep a compatibility alias in the REST API for one major version.
- Tokens reference `environment_id`, which implies the project and team.
- Sandbox = a project of kind `sandbox` owned by a user. It has default limits and a default token expiry.
- Budgets and limits are attachable at team, project, environment and token level. The `effective-config` resolver gains the extra levels.
- Presets: they become templates (copy on apply). Existing preset links are migrated by copying their values onto the linked objects.
- Body logging: a new table for request bodies (separate from `audit_log`), with a retention job, written only when enabled for the environment.
- Admin actions are split from gateway requests (Requests vs Settings → Activity). Today both live in `audit_log`, distinguished by `action`.
- Migration of existing data:
  - every service → a project in the Default team, with one `production` environment
  - every token → that environment
  - the Default service → a project in the Default team
- Insights: computed server-side from existing usage queries. No new storage.

## 8. Order of work inside the redesign branch

1. **Foundations:**
   - design tokens (warm neutrals, dark values, data palette), fonts
   - restyled shadcn primitives via theme variables, not by editing `ui/`
   - new layout shell: sidebar, scope switcher, ⌘K
2. **Identity:** logo drafts, then the accent color, then login, setup and invite screens.
3. **Data model:** teams, environments, sandbox, the renames, and the limits chain.
4. **Overview** (bento plus insights).
5. **Requests** (table, drawer, live tail).
6. **Costs** reorganised, including the Budgets view.
7. **Project hub, Tokens, Providers, Members/Teams, Settings.**
8. **Models catalog**, then the **Playground**.
9. **Mobile pass, empty states, motion polish, and a screenshot refresh** for the README.

## 9. Open questions

- Accent color: decided after the logo drafts.
- Presets: purely copy-on-apply, or an optional "linked template" for large organisations?
- Do Team admins manage provider keys for their team, or are provider keys org-admin only?
- Sandbox defaults: budget size, token expiry, and whether org admins can disable sandboxes.
- Body-logging retention defaults, and whether stored bodies are encrypted at rest with `ENCRYPTION_KEY`.
- Should the Playground also run "as a project token", to test a project's policies? (Not chosen for now.)
