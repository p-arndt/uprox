# Data model plan: teams, projects, environments, sandbox

Status: approved (2026-11-15). Source: CONCEPT.md §3 and §7. Nothing here is built yet.

## Today (v0.29)

- One flat workspace. `service` holds tokens. `machine_token` belongs to one service.
- One role per user (`user.role`: owner, admin, member), plus two instance toggles:
  `membersCanManageTokens` and `membersCanManageServices`.
- Limits come from a five-layer cascade: instance defaults → service preset → service inline →
  token preset → token inline. Presets (`policy`) stay linked, so editing one changes every
  service and token that uses it.
- Budgets are separate pools: instance, service and token. A request must fit all three.
  Spend is summed from `audit_log` by `service_id` and `token_id`.
- `audit_log` mixes gateway traffic and admin actions. The `action` prefix tells them apart.

## Target

```
Org (instance)            settings row: org budget, defaults, provider keys, SSO, prices
├─ Team                   team budget and limits; team admins
│  └─ Project             was "service"; kind = app | agent | workload
│     └─ Environment      production (default), staging, dev, …; own budget and limits
│        └─ Token         narrows further; own budget
└─ Sandbox (per user)     a project of kind "sandbox" with one environment, owned by a user
```

Every level can only narrow what it inherits. Each budget is its own pool, so a request must
fit the org, team, project, environment and token budgets.

## Schema changes

| Table                                                                   | Change                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `team` (new)                                                            | `id`, `name`, `slug` (unique), inline limit fields (same set as today's service), `created_at`, `deleted_at`                                                                                                                                                                                               |
| `team_member` (new)                                                     | `team_id`, `user_id`, `role` (`admin` or `member`); PK (team, user)                                                                                                                                                                                                                                        |
| `service` → `project`                                                   | Renamed. New: `team_id` (null only for sandboxes), `kind` (`app`, `agent`, `workload` or `sandbox`; replaces `type`), `owner_user_id` (sandbox only), `slug`. `policy_id` is dropped (see Templates).                                                                                                      |
| `environment` (new)                                                     | `id`, `project_id`, `name`, `slug` (unique per project), inline limit fields, `provider_secret_id` (moved down from the project), `log_bodies` (bool, default off; used later by the Requests drawer), `is_default`, `created_at`, `deleted_at`                                                            |
| `machine_token`                                                         | `service_id` → `environment_id`. `policy_id` is dropped.                                                                                                                                                                                                                                                   |
| `audit_log`                                                             | `service_id` → `project_id`. New: `team_id` and `environment_id`, written when the row is created, plus indexes `(team_id, created_at)` and `(environment_id, created_at)`. Budget checks then stay single-index sums with no joins on the hot path, and history stays correct if a project changes teams. |
| `policy` → `template`                                                   | Renamed. No foreign keys point to it any more. Applying a template copies its values into a form.                                                                                                                                                                                                          |
| `budget_alert_state`                                                    | The `scope` column also accepts `team`, `project` and `environment` (`service` is migrated to `project`).                                                                                                                                                                                                  |
| `settings`                                                              | New: `sandbox_enabled` (default on), `sandbox_monthly_budget_usd` (default 10) and `sandbox_token_ttl_days` (default 7). `membersCanManage*` are removed: team roles replace them.                                                                                                                         |
| `user.role`                                                             | Stays the org role: `owner` and `admin` become **Org admin**, `member` stays **Member**.                                                                                                                                                                                                                   |
| `invitation`                                                            | New: optional `team_id` and `team_role`, so an invite can place someone straight into a team.                                                                                                                                                                                                              |
| `rate_limit_window`, `model_price`, `provider_secret`, `response_cache` | Unchanged.                                                                                                                                                                                                                                                                                                 |

## Limits chain

`effective-config` grows from five layers to six: org defaults → team → project → environment →
token. The template layers disappear, because templates no longer link to anything.

- **Allowlists** (providers, models): the intersection of every non-empty list, as today.
- **Scalar values** (rate limit, cache TTL, preferred provider): the nearest set value wins.
  A level may only set a value that is equal or stricter than what it inherits. The form shows
  the inherited value and its source as a placeholder ("60/min from team Platform").
- **Budgets:** each level is its own pool, and the gateway checks all of them.
- The explain view (CONCEPT §3.1, the limits panel) uses the same function, so the UI and the
  gateway can never disagree.

## Permissions

| Capability                                       | Org admin | Team admin (own teams) | Member                                             |
| ------------------------------------------------ | --------- | ---------------------- | -------------------------------------------------- |
| Providers, prices, SSO, org settings, teams      | yes       | no                     | no                                                 |
| Team settings, members and budget                | yes       | yes                    | no                                                 |
| Projects and environments (create, edit, delete) | yes       | yes                    | no                                                 |
| Tokens in team projects                          | yes       | yes                    | create and revoke their own (the old toggle's job) |
| Own sandbox                                      | yes       | yes                    | yes                                                |
| See requests and costs                           | all       | own teams              | own teams and own sandbox                          |

One function, `can(user, action, scope)`, resolves this, and both the routes and the REST API
use it. `requirePermission` becomes a thin wrapper around it.

## Migration of existing data

The migration runs in a single SQL transaction and is written by hand. The Drizzle file is only
the starting point.

1. Create a team "Default" with slug `default`. Everyone becomes a member of it: Org admins as
   team admins, everyone else as members.
2. Rename `service` to `project` and set `team_id` to the Default team.
3. Create one `production` environment per project (`is_default = true`). Move the project's
   `provider_secret_id` into it.
4. Point every token at its project's production environment.
5. Backfill `audit_log.team_id` and `environment_id` from the project. On large instances this
   is the slow step, so it runs in batches of 50k rows.
6. Templates: copy each linked preset's values into the inline fields of every project and
   token that uses it, and only where the inline field is NULL. Allowlists are the exception:
   where the inline list is already set, the two lists are intersected, because the cascade
   intersects them. Then drop the links. The per-field rules are in the migration comment.
7. Port the member toggles: if `membersCanManageTokens` was on, members may create tokens in
   their team; if it was off, they may only manage their sandbox.

**Safety net:** before the migration, a test seeds a fixture with presets, overrides and
budgets. It resolves the effective config of every token before and after, and the results
must be identical. That test is the gate for this phase.

**Rollback:** the down migration is not supported (as with the existing migrations). The
release notes tell admins to take a backup first.

## Gateway hot path

Token lookup becomes one query: token → environment → project → team, plus the settings row.
It is cached per token as today. Budget checks run per scope, each as an index sum over
`audit_log (<scope>_id, created_at)`. Two more scopes add two more sums per request. These sums
are the same kind of query as today's `service` and `token` checks.

## REST API

- `/api/projects` and `/api/projects/[id]` are new. `/api/services` stays as an alias for one
  major version and responds with a `Deprecation` header.
- `/api/teams` and `/api/projects/[id]/environments` are new.
- Tokens: `POST` takes `environmentId`. For one major version, `serviceId` is still accepted and
  means "the default environment of that project".
- `/api/policies` → `/api/templates`, with an alias for one major version.

## UI that depends on this

- **Scope switcher** in the top bar: `[Team ▾] / [Project ▾] / [Env ▾]`. It is stored in the URL
  (`?team=&project=&env=`), and the last scope is remembered in a cookie. The scoped pages are
  Overview, Requests, Costs and Tokens.
- **Project hub** with the tabs Overview, Tokens, Environments, Limits (the inheritance chain),
  Connect and Settings.
- **Members page:** gets a Teams tab, and invites get a team picker.
- **Sandbox:** "New token" without a project goes to your sandbox. A sandbox token can be
  "promoted" into a real environment.

## Phases

Done: all six phases (rename, environments, teams, templates copy-on-apply, sandbox, scope switcher), 2026-11-15. SvelteKit 3 upgrade landed between them.

Each phase leaves the app working and keeps the tests green. Each is one or two Haiku work
packages.

| Phase                     | Contents                                                                                                                            | Done when                                                                                |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 1 Rename                  | `service` → `project`, `policy` → `template` across the DB, code, API (with aliases) and tests. Pure mechanics, no behavior change. | The whole suite is green, and no `service` identifiers are left outside the API aliases. |
| 2 Environments            | Table, token → environment, audit `environment_id`, environment budget scope, environment limit layer, migration steps 3–5          | The equivalence test passes; tokens and requests show their environment.                 |
| 3 Teams and roles         | `team`, `team_member`, audit `team_id`, team budget scope, `can()`, invites with a team, migration steps 1 and 7                    | The permission matrix is covered by DB tests; members only see their teams.              |
| 4 Templates copy-on-apply | Migration step 6, "Apply template" in the limit forms, drop the links                                                               | The equivalence test passes; editing a template changes nothing else.                    |
| 5 Sandbox                 | Created on first use, default budget and expiry, promote flow, org toggle                                                           | A new member can create a test token without asking an admin.                            |
| 6 Scope switcher          | Top bar switcher, scoped queries for Overview, Requests, Costs and Tokens, URL state                                                | A switched scope filters every scoped page and survives a reload.                        |

The project hub, the token create flow and the Costs budgets view build on phases 2–6 and come
after them.

## Decisions (2026-11-15)

1. Rename in the DB as well: `service` → `project`, `policy` → `template` (phase 1).
2. Templates are copy-on-apply only; no linked mode.
3. Provider keys are Org-admin only; an environment can pin one of the org's keys.
4. Sandbox: $10 per month, tokens expire after 7 days, Org admins can turn sandboxes off.
5. Environments have free names, with `production` as the default.
