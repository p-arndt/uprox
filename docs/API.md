# Admin REST API

The dashboard's resources (projects, tokens, provider keys, templates, pricing, audit) can be
managed over a JSON API under `/api`. This is the **admin** API; the gateway surface that
applications call with a machine token (`/v1/*`, `/openai/*`, Gemini) is documented in the
README.

A runnable end-to-end example is [`examples/provision.mjs`](../examples/provision.mjs).

## Renamed resources

`services` are now `projects` and `policies` are now `templates`. The new paths and JSON
fields are the ones documented below:

- `/api/projects` and `/api/templates` replace `/api/services` and `/api/policies`. The old
  paths still answer for one major version with the same behaviour, plus two response headers:
  `Deprecation: true` and `Link: </api/projects>; rel="successor-version"` (the matching
  successor path for each request).
- Request bodies on the old paths, and on `POST /api/tokens` and `PATCH /api/tokens/:id`, also
  accept the old key `serviceId` (as `projectId`). If both spellings are sent, the new one wins.
- Templates are no longer linked to projects or tokens. The old `policyId` and the `templateId`
  field are refused with a `400` (see [Templates](#templates)).
- Responses use the new field names everywhere: `projectId`.
- The dashboard pages moved too: `/app/services` is `/app/projects` and `/app/policies` is
  `/app/templates`. The old URLs redirect with `308`.

## Authentication

The admin API uses the same **session cookie** as the dashboard (better-auth). Machine tokens
(`uprox_live_…`) are not accepted here.

1. Sign in with `POST /api/auth/sign-in/email` (or `POST /api/auth/sign-up/email`) and a JSON body
   `{ "email", "password" }` (sign-up also takes `name`).
2. Send the returned `Set-Cookie` values back as `Cookie` on every request.
3. Send an `Origin` header matching the instance URL (`ORIGIN`) on mutating requests.

### Permissions

Every endpoint requires a signed-in user (`401` otherwise). Writes require a capability; missing it
is a `403`. Access comes from two roles: the **org role** (`owner`, `admin`, `viewer` or `member`)
and the **team role** (`admin` or `member`) in each team the user belongs to. Owners and admins are
the Org admins and hold every capability in every team. A viewer reads every team like an Org
admin but holds no capability of its own; in teams where it has a team role, that role applies.

| Capability                                | Org admin | Team admin (own team) | Team member (own team)                                                                                       |
| ----------------------------------------- | --------- | --------------------- | ------------------------------------------------------------------------------------------------------------ |
| `providers:manage`                        | yes       | no                    | no                                                                                                           |
| `templates:manage`                        | yes       | no                    | no                                                                                                           |
| `pricing:manage`                          | yes       | no                    | no                                                                                                           |
| `settings:manage`                         | yes       | no                    | no                                                                                                           |
| `members:manage`                          | yes       | no                    | no                                                                                                           |
| `teams:admin` (create, delete teams)      | yes       | no                    | no                                                                                                           |
| `team:manage` (settings, members, budget) | yes       | yes                   | no                                                                                                           |
| `projects:manage`                         | yes       | yes                   | only if the team allows members to manage projects                                                           |
| `tokens:manage`                           | yes       | yes                   | only if the team allows members to create tokens; a member may change or revoke only the tokens they created |

**Visibility.** Reads are scoped to the teams the caller belongs to, plus the caller's own
sandbox: projects, environments, tokens, audit rows, usage and costs. Org admins and viewers see
every team and every sandbox. An entity in another team or someone else's sandbox is reported as `404`, the same
as an unknown id, so its existence is not revealed.

**Sandboxes.** Each user has one personal sandbox, a project with no team. It is created on first
use. Its owner may create, change, revoke and delete tokens in it, and nothing else. Org admins may
also change its limits. Sandboxes are off when an Org admin turns them off in settings; their tokens
then get `403` with `sandboxes are disabled` until they are turned back on.

## Teams

A team owns projects and tokens and is its own budget pool. Every project belongs to one team.
The instance starts with a `Default` team (slug `default`); new projects default to it. Team
limits and budgets sit between the org defaults and the project in the limits cascade (see
[Inline limits](#inline-limits)).

| Field                      | Type                                | Notes                                               |
| -------------------------- | ----------------------------------- | --------------------------------------------------- |
| `name`                     | string                              | required on create; the slug is derived from it     |
| `department`               | string \| null                      | reporting label only (Costs group-by); Org admins   |
| `membersCanCreateTokens`   | boolean                             | plain members may create tokens (default `true`)    |
| `membersCanManageProjects` | boolean                             | plain members may manage projects (default `false`) |
| inline limits              | see [Inline limits](#inline-limits) | the team layer of the cascade                       |

### `GET /api/teams`

The teams the caller belongs to (all teams for an Org admin), oldest first, with member and project
counts.

### `POST /api/teams` (`teams:admin`)

Creates a team. Returns `201` with the team row.

### `GET /api/teams/:id`

One visible team, or `404`.

### `PATCH /api/teams/:id` (`team:manage`)

Renames the team, changes its flags or its limits. `name` cannot be blank. Changing `department`
needs an Org admin (`403` otherwise); `null` or `""` clears it. `null` clears an inline
limit. The slug never changes.

### `DELETE /api/teams/:id` (`teams:admin`)

Retires the team. `409` while it still has live projects: move or delete them first. `204`.

### `GET /api/teams/:id/members`

Members of a visible team, team admins first.

### `POST /api/teams/:id/members` (`team:manage`)

| Field    | Type                | Notes            |
| -------- | ------------------- | ---------------- |
| `userId` | uuid, required      | an existing user |
| `role`   | `admin` \| `member` | required         |

Adds the user to the team, or changes their role if they are already in it. Returns `201` with the
member list.

### `PATCH /api/teams/:id/members` (`team:manage`)

Same body as `POST`; the user must already be a member (`404` otherwise). Returns the member list.

### `DELETE /api/teams/:id/members` (`team:manage`)

Body `{ "userId": uuid }`. Removes the user from the team; their projects and tokens stay with the
team. `204`.

## Conventions

- **Bodies** are JSON objects. Invalid JSON or a non-object body is a `400`.
- **Unknown fields are ignored.** Each endpoint reads an explicit list of fields (below); anything
  else, including read-only columns such as `id` or `createdAt`, is silently dropped.
- **Tri-state fields** (marked _nullable_): omit the key to leave the value unchanged (or use the
  default on create), send `null` to clear it (for inline limits: inherit from the layer above or
  the instance default), send a value to set it. For scalar fields `""` is treated like `null`.
- **Numbers** may be sent as JSON numbers or numeric strings. Prices, budgets, rate limits and
  TTLs must be `>= 0`; fields marked _integer_ reject fractions.
- **Arrays of strings**: entries are trimmed and blank entries dropped. `[]` is a real value
  ("allow all"), distinct from `null`.
- **Ids** are UUIDs. A malformed id in the path is a `404`; a malformed id in a body field is a
  `400`. A syntactically valid id that references nothing (e.g. an unknown `environmentId`) is a `400`.
- **PATCH** updates only the fields sent. A PATCH body containing none of the accepted fields is a
  `400` (`No updatable fields provided`).
- **Status codes**: list `200` (JSON array), create `201` (created row), update `200` (updated
  row), delete `204` (no body; idempotent, also for ids that no longer exist). Exception: token
  revocation, see below.

### Errors

Every error response has a JSON body:

```json
{ "error": "rateLimitPerMinute must be a non-negative integer", "field": "rateLimitPerMinute" }
```

| Status | Meaning                                                                              |
| ------ | ------------------------------------------------------------------------------------ |
| `400`  | Invalid body or field (`field` names the offending key when there is one)            |
| `401`  | Not signed in                                                                        |
| `403`  | Signed in but missing the capability                                                 |
| `404`  | Unknown or malformed id                                                              |
| `409`  | Conflicts with an existing record                                                    |
| `500`  | Unexpected server error (`{ "error": "Internal server error" }`), logged server-side |

`401` and `403` responses also carry `message` (same text as `error`) for clients written against
the earlier SvelteKit error shape.

## Projects

A project is a machine identity that owns tokens and may carry limits of its own.

### `GET /api/projects`

Active (non-retired) projects in the caller's teams, newest first. Each row carries `teamId`. A
sandbox is listed with `type: "sandbox"`, `teamId: null` and its `ownerUserId`.

### `POST /api/projects` (`projects:manage`)

| Field           | Type                                | Notes                                                                                                                                 |
| --------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `name`          | string, required                    |                                                                                                                                       |
| `teamId`        | uuid                                | owning team; default: the Default team for an Org admin, or the caller's only team in which they may manage projects. Otherwise `400` |
| `type`          | string                              | free-form, default `app`                                                                                                              |
| `description`   | string                              |                                                                                                                                       |
| `allowedModels` | string[], nullable                  | model allowlist (trailing `*` globbing)                                                                                               |
| inline limits   | see [Inline limits](#inline-limits) |                                                                                                                                       |

A `templateId` (or `policyId`) is a `400`: templates are applied by copying their values, so send
the limit fields instead.

Returns `201` with the project row, which carries `teamId`. Every project starts with one `production` environment (the
default). Project names are unique (case-insensitive) among live projects; a taken name is a `409`,
on `PATCH` as well. A `providerSecretId` sent here is ignored: the pinned provider key now lives on
the environment (see [Environments](#environments)).

### `PATCH /api/projects/:id` (`projects:manage`)

Same fields as create, all optional. `name` and `type` cannot be blank; `description`,
`allowedModels` and the inline limits are nullable. `teamId` moves the project to
another team; the caller must manage projects in both teams. Returns the updated project row;
`404` for unknown, retired or invisible projects.

### `DELETE /api/projects/:id` (`projects:manage`)

Retires the project (soft delete) and revokes its active tokens. `204`.

## Environments

An environment is a deployment stage of a project (`production`, `staging`, …). Each token belongs
to exactly one environment. An environment has its own inline limits and its own budget pool, which
apply on top of the project's, and it can pin one provider key. Every project has exactly one
default environment (`isDefault: true`, normally `production`); tokens use it unless told otherwise.

An environment object: `id`, `projectId`, `name`, `slug`, `isDefault`, `providerSecretId`
(nullable), the inline limit fields, `logBodies`, `createdAt`. Retired environments are hidden.

### `GET /api/projects/:id/environments`

Live environments of the project, the default first. `404` for an unknown or retired project.

### `POST /api/projects/:id/environments` (`projects:manage`)

| Field              | Type                                | Notes                                                               |
| ------------------ | ----------------------------------- | ------------------------------------------------------------------- |
| `name`             | string, required                    | free name, e.g. `staging`                                           |
| `slug`             | string                              | lowercase letters, digits and dashes; default is the slugified name |
| `providerSecretId` | uuid                                | pin a specific provider key                                         |
| `allowedModels`    | string[], nullable                  | model allowlist (trailing `*` globbing)                             |
| inline limits      | see [Inline limits](#inline-limits) |                                                                     |

Returns `201` with the environment. A slug already used by a live environment of the project is a
`409` with `field: "slug"`.

### `PATCH /api/projects/:id/environments/:envId` (`projects:manage`)

Same fields as create except `slug`, which is fixed after creation (the API and tokens depend on
it). Every field is optional and nullable where it makes sense, and `null` clears an override.
Returns the updated environment.

### `DELETE /api/projects/:id/environments/:envId` (`projects:manage`)

Retires the environment and revokes its active tokens. `204`. The default environment and the
project's last live environment cannot be deleted: `409`.

## Tokens

### `GET /api/tokens`

Tokens of active projects, newest first, including project and environment names,
`environmentId`, inline limits and `recopyable`. Never includes the token secret or its hash.

### `POST /api/tokens` (`tokens:manage`)

| Field           | Type                                | Notes                                                                    |
| --------------- | ----------------------------------- | ------------------------------------------------------------------------ |
| `name`          | string, required                    |                                                                          |
| `projectId`     | uuid                                | omit to use the auto-created `Default` project                           |
| `sandbox`       | boolean                             | `true` files the token in the caller's sandbox, created on first use     |
| `environmentId` | uuid                                | must belong to the project; default is the project's default environment |
| `scopes`        | string[]                            | default `[]`                                                             |
| `allowedModels` | string[]                            | default `[]` (no extra restriction)                                      |
| `expiresAt`     | ISO date string or epoch ms         | sandbox tokens default to the sandbox lifetime (7 days); see below       |
| inline limits   | see [Inline limits](#inline-limits) |                                                                          |

Returns `201` with the token row plus `token`, the plaintext secret. **It is returned only once.**

A sandbox token (`sandbox: true`, or a request that names no project when the caller has no team to
file under) expires after the sandbox lifetime by default. The caller may pick an earlier
`expiresAt`, but not none and not a later one: those are a `400` naming `expiresAt`.
The response carries `environmentId`. An unknown or retired `projectId` or `environmentId` is a
`400` with that field named, and so is a request that names no project while the caller belongs to
no team, or to several and none of them is the default for them. A project in a team where the
caller may not create tokens is a `403`. `serviceId` is still accepted for `projectId`, and it
means the project's default environment.

### `PATCH /api/tokens/:id` (`tokens:manage`)

Accepts `name`, `scopes`, `allowedModels`, `environmentId` and the inline limits. `environmentId` moves the token to another environment, and its project follows. `projectId`
alone moves it to that project's default environment, unless it names the project the token is
already in. `scopes` and `allowedModels` cannot be `null` (send `[]` instead). Returns the updated
token row (without secret columns). Revoked tokens are a `404`.

- `expiresAt`: ISO date or epoch ms, must be in the future; `null` removes the expiry. In a sandbox
  the expiry may only be shortened, so `null` and dates past the sandbox lifetime are a `400`.
- `recopyable`: only `false` is accepted. It deletes the stored secret for good, so the token can't
  be revealed again.

### `POST /api/tokens/:id/promote` (`tokens:manage`)

Moves a sandbox token into an environment of a real project. Body: `{ "environmentId": uuid }`. The
environment's project must be one the caller may manage tokens in. The secret, the expiry and the
limits stay as they are. Past audit rows keep the sandbox they were written under. Returns the
token row. A token outside a sandbox is a `400`, and a revoked token is a `404`.

### `POST /api/tokens/:id/rotate` (`tokens:manage`)

Issues a replacement secret for a live token. Body: `{ "overlapSeconds": 0 | 3600 | 86400 | 604800 }`,
how long the old token keeps working: `0` revokes it at once, the others set its expiry to now plus
that window. Any other value is a `400` naming `overlapSeconds`.

The new token keeps the old token's name, environment, scopes, model allowlist, inline limits,
expiry and re-copy setting. Returns `201` with the new token row, its plaintext secret in `token`
(**returned only once**), and `previous` with the retired token's `id`, `expiresAt` and `revokedAt`.
The old token's expiry only moves earlier, so rotating never extends a lifetime. A revoked or
already expired token is a `400`; a token the caller cannot manage is a `403`, and an unknown one a `404`.
Audited as `token.rotate` on the old token.

### `DELETE /api/tokens/:id` (`tokens:manage`)

Revokes the token. Unlike the other deletes this returns **`200`** with `{ "id", "revokedAt" }`.

## Provider keys

### `GET /api/providers`

Provider secrets grouped by provider, highest priority first: `id`, `provider`, `label`,
`baseUrl`, `priority`, `hint` (last 4 characters), timestamps. The secret itself is never
returned. Org admins only: any other caller gets `404`, the same as for a missing route.

### `POST /api/providers` (`providers:manage`)

| Field      | Type             | Notes                                                         |
| ---------- | ---------------- | ------------------------------------------------------------- |
| `provider` | string, required | a known provider id (`openai`, `anthropic`, `azure`, …)       |
| `secret`   | string, required | the upstream API key                                          |
| `label`    | string           | tells several keys of one provider apart                      |
| `baseUrl`  | string           | required for providers with a per-deployment endpoint (Azure) |
| `priority` | integer          | default `0`; may be negative                                  |

Returns `201` with `{ "id", "provider" }`.

### `DELETE /api/providers/:id` (`providers:manage`)

`204`. Projects pinned to the key fall back to the provider's default key.

## Templates

Reusable sets of limit and access values. Nothing links to a template: a form applies it by copying
its values into the fields, and the copy is then independent of the template.

### `GET /api/templates`

All templates, newest first. Org admins only: any other caller gets `404`.

### `POST /api/templates` (`templates:manage`)

| Field                | Type                   | Default          |
| -------------------- | ---------------------- | ---------------- |
| `name`               | string, required       |                  |
| `allowedProviders`   | string[]               | `[]` (all)       |
| `allowedModels`      | string[]               | `[]` (all)       |
| `preferredProvider`  | string, nullable       | `null`           |
| `rateLimitPerMinute` | integer >= 0           | `0` (unlimited)  |
| `dailyBudgetUsd`     | number >= 0            | `0` (unlimited)  |
| `monthlyBudgetUsd`   | number >= 0            | `0` (unlimited)  |
| `cacheTtlSeconds`    | integer >= 0, nullable | `null` (inherit) |

Returns `201` with the template row.

### `PATCH /api/templates/:id` (`templates:manage`)

Same fields, all optional. Only `preferredProvider` and `cacheTtlSeconds` accept
`null`. Returns the updated row.

### `DELETE /api/templates/:id` (`templates:manage`)

`204`. Projects and tokens keep the values they copied; nothing else changes.

## Pricing

Per-model USD prices per million tokens. Custom rows override the built-in defaults.

### `GET /api/pricing`

Effective prices for every model: the custom row where one exists, otherwise the default.

### `POST /api/pricing` (`pricing:manage`)

Creates the custom price for `model`, or replaces it if one exists.

| Field                   | Type                   | Notes                                                               |
| ----------------------- | ---------------------- | ------------------------------------------------------------------- |
| `model`                 | string, required       | model name or prefix, lower-cased on write                          |
| `provider`              | string, nullable       |                                                                     |
| `inputPerMtok`          | number >= 0, required  |                                                                     |
| `outputPerMtok`         | number >= 0, required  |                                                                     |
| `cacheReadPerMtok`      | number >= 0, nullable  | omitted: derived from the input price                               |
| `cacheWritePerMtok`     | number >= 0, nullable  | omitted: derived from the input price                               |
| `longInputPerMtok`      | number >= 0, nullable  | omitted: single rate card                                           |
| `longOutputPerMtok`     | number >= 0, nullable  | long-context rate card                                              |
| `longCacheReadPerMtok`  | number >= 0, nullable  | long-context rate card                                              |
| `longCacheWritePerMtok` | number >= 0, nullable  | long-context rate card                                              |
| `longMinPromptTokens`   | integer >= 1, nullable | prompt tokens at which the long card applies; omitted/null: 272,000 |

Returns `201` with the price row.

### `PATCH /api/pricing/:id` (`pricing:manage`)

Same fields except `model`, all optional. `inputPerMtok` and `outputPerMtok` cannot be `null`.
Only custom rows can be updated; default rows are a `404`.

### `DELETE /api/pricing/:id` (`pricing:manage`)

Deletes a custom row, reverting the model to its default price. `204`.

## Audit log

### `GET /api/audit?limit=N`

The most recent audit entries, newest first. `limit` defaults to `100`, maximum `500`.

## Notifications

Each signed-in user has an inbox of the events sent to them. The top bar's bell shows the unread count; the same events feed the Overview's "Needs attention" list.

Who receives an event: every org admin (owner or admin), the admins of the event's team, and the person the event is about (a token's creator, a sandbox's owner, a new member). Members see only their own events.

Events: `budget.warn`, `budget.over`, `token.expiring` (within 7 days), `token.unused` (no use for 30 days), `provider.test_failed`, `provider.auth_errors` (5 or more upstream 401/403 in 5 minutes), `project.error_rate` (over 20% errors in 15 minutes, with at least 20 requests), `project.latency` (p95 over twice the project's 7-day p95), `member.joined`.

### `GET /api/notifications`

The caller's inbox, newest first, up to 30 items, with the unread count:

```json
{
	"unread": 2,
	"items": [
		{
			"id": "…",
			"kind": "budget.over",
			"level": "danger",
			"title": "Team Ops is over its daily budget",
			"body": "Spend: $12.00 of $10.00 (120%).",
			"href": "/app/teams/…",
			"createdAt": "2026-11-15T09:12:00.000Z",
			"read": false
		}
	]
}
```

### `POST /api/notifications/read`

Mark events read. Send `{ "all": true }` for the whole inbox, or `{ "ids": ["…"] }` for up to 100 events. Returns `{ "updated": n }`.

### Channels: email and webhooks

Email goes to the event's recipients through the instance SMTP settings, and is skipped when SMTP is not configured. Budget events also go to the budget notification address, when one is set.

Webhooks are org-wide and managed in **Settings → Notifications** (org admins only); they are not part of this API. Each webhook has a format and a URL:

- `slack`: a `text` fallback plus one mrkdwn block, with a link back to uprox.
- `teams`: a `MessageCard`, with the level as its colour and an "Open in uprox" action.
- `discord`: a `content` string (bodies are cut at 1500 characters).
- `generic`: `{ kind, level, title, body, url, createdAt }`.

Deliveries time out after 5 seconds and are not retried. A failed delivery is logged without the URL, since the URL is a secret and is stored encrypted. The event matrix (which event goes to which channel) is stored per instance; an event kind with no matrix entry uses its default: email for budget events, nothing else.

## Inline limits

Teams, projects, environments and tokens accept these override fields directly (all nullable; `null` = inherit):

| Field                | Type         |
| -------------------- | ------------ |
| `allowedProviders`   | string[]     |
| `preferredProvider`  | string       |
| `rateLimitPerMinute` | integer >= 0 |
| `dailyBudgetUsd`     | number >= 0  |
| `monthlyBudgetUsd`   | number >= 0  |
| `cacheTtlSeconds`    | integer >= 0 |

The layers, most general first, are the instance defaults, the team, the project, the environment
and the token. Each budget is its own pool: a
request must fit the instance, team, project, environment and token budgets that are set.
See `src/lib/server/effective-config.ts` for how the layers combine.
