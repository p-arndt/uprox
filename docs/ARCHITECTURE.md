# Architecture

[SPEC.md](SPEC.md) defines the behaviour. This page says where it lives.

## Services

```
             ┌─ /v1, /v1beta ───► gateway (Go) ──► providers
Traefik ─────┤                       ▲
             │                       │ /internal (own port, shared secret)
             └─ everything else ──► console (SvelteKit)
```

Both use one Postgres. The console asks the gateway for effective limits, connection tests and model lists; the gateway never calls the console. The internal listener serves `/internal/tokens/{id}/effective`, `/internal/projects/{id}/effective`, `/internal/connections/{id}/test`, `/internal/models` and `/internal/metrics`.

## Request path

1. `httpapi` authenticates the token against the in-memory snapshot, then reads the body.
2. `gateway` checks the token's endpoint restriction.
3. `routing` expands the model name to targets; `limits` filters them by allowed models and connections.
4. The rate limit is checked in Postgres, if one is set.
5. For each target: plan passthrough or translation, check file references, replay the response cache, reserve budget.
6. Call the provider, stream or buffer the answer, read usage. A retryable failure moves on to the next alias target.
7. Price the usage, settle the reservation and queue the log row.

The recorder writes log rows and spend counters in one transaction, every 250 ms or 500 rows. Its queue is bounded; when it is full, budgeted requests get `503`.

Configuration is a snapshot in memory, reloaded on Postgres `NOTIFY` and every 30 seconds. On a database outage the last snapshot stays in use.

## `gateway/internal`

| Package     | Contents                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------ |
| `domain`    | Shared types; imports nothing from the module                                              |
| `gateway`   | The request pipeline, endpoints and the interfaces it needs; `rawjson`, `usage`, `metrics` |
| `httpapi`   | Public and internal HTTP handlers, error rendering                                         |
| `routing`   | Model name to connection                                                                   |
| `limits`    | The only place that combines the four levels                                               |
| `budget`    | Reservations against spend counters                                                        |
| `pricing`   | Rate cards, cost and estimates                                                             |
| `provider`  | What is fixed per provider: URLs, auth, native formats, model lists                        |
| `catalog`   | Background listing of each connection's models                                             |
| `llm`       | Canonical request and events; codecs in `responses`, `messages`, `chat`, `gemini`          |
| `upstream`  | HTTP client with the address guard                                                         |
| `postgres`  | All SQL; the only package that imports pgx                                                 |
| `apierr`    | Gateway errors, independent of wire format                                                 |
| `sse`       | Server-sent events                                                                         |
| `secretbox` | AES-256-GCM, the same format as the console                                                |
| `config`    | Environment variables                                                                      |
| `buildinfo` | Version                                                                                    |

`cmd/gateway` wires these together. `cmd/loadtest` is the load test.

## Console

- `src/routes`: pages and form actions. `src/lib/features`: UI grouped by feature. `src/lib/components/ui`: generated shadcn components.
- `src/lib/permissions.ts`: the permission list, the built-in roles and `can()`.
- `src/lib/server`:

| Area          | Modules                                                                                                          |
| ------------- | ---------------------------------------------------------------------------------------------------------------- |
| Access        | `access`, `visibility`, `members`, `auth`, `auth-config`, `password-reset`, `own-password`, `setup`, `bootstrap` |
| Configuration | `teams`, `projects`, `tokens`, `connections`, `aliases`, `limits`, `settings`                                    |
| Prices        | `pricing`, `model-prices`, `price-sync`, `litellm-prices`, `cost-backfill`                                       |
| Analytics     | `request-queries`, `usage-analysis`, `usage-queries/`, `budget-status`, `budget-alerts`                          |
| Other         | `gateway-client`, `audit`, `crypto`, `email`, `log-retention`                                                    |

Permissions are checked inside the server function that reads or writes, not in the route. Every query over requests takes a visibility.

## Schema ownership

Drizzle owns the schema: `src/lib/server/db/schema.ts` generates `drizzle/`, and the console applies it at start under an advisory lock.

| Writer  | Tables                                                                                                       |
| ------- | ------------------------------------------------------------------------------------------------------------ |
| Console | Configuration, roles, auth tables, `model_price`, `audit_log`, `budget_alert_state`                          |
| Gateway | `request_log`, `spend_counter`, `rate_limit_window`, `response_cache`, `provider_file`, `token.last_used_at` |

Two exceptions: when a missing price is added, the console's cost backfill fills the cost of unpriced `request_log` rows and adds it to `spend_counter`. And `log-retention` deletes `request_log` rows older than the period in the settings.

The gateway reads with plain SQL, so rename a column in `schema.ts` and `gateway/internal/postgres` together. A new configuration table needs a `*_notify_config` trigger in its migration.

## Adding a provider

1. Add the `ProviderKind` in `domain`.
2. Describe it in `provider`: `Lookup` (base URL, prefixes, endpoints), `BaseURL`, `NativeFormats`, `GenerationURL`, `SetAuth`, `ModelsRequest`, `ParseModels`.
3. If clients' headers must reach it, extend `clientHeaders` in `gateway`.
4. Add it to `src/lib/server/providers.ts`, and its prices to the price list.

A provider with its own wire format also needs the steps below.

## Adding a wire format

1. Add the `llm.Format` constant and a package under `llm/`. A format clients speak implements `ClientCodec`; one a provider speaks implements `UpstreamCodec`.
2. Register it in `clientCodec` and `upstreamCodec` in `gateway/translate.go`.
3. For a client format, add the route in `httpapi/public.go` and its error shape in `httpapi/errors.go`.
4. Teach usage reading, the output limit estimate and the cache rule about its fields.

A codec must not lose data silently: reject with a `400` naming the field, or report it in `x-uprox-dropped-params`.
