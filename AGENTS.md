# uprox

Self-hosted LLM gateway. Two services, one Postgres. `docs/SPEC.md` is the source of truth for
behaviour; change it first when behaviour changes.

| Part      | Path       | Owns                                                                   |
| --------- | ---------- | ---------------------------------------------------------------------- |
| Gateway   | `gateway/` | Go. All LLM traffic, limits, budgets, request log                      |
| Console   | `src/`     | SvelteKit. Login, configuration, permissions, analytics                |
| Migration | `drizzle/` | Generated from `src/lib/server/db/schema.ts`; the console applies them |

## Rules

- **Limits are computed in Go only** (`gateway/internal/limits`). The console asks the gateway's
  internal API. Never re-implement the cascade in TypeScript.
- **The gateway reads the schema with plain SQL.** Rename a column in `schema.ts` and
  `gateway/internal/postgres` together.
- **New configuration tables need a `*_notify_config` trigger** in their migration, otherwise
  gateways notice changes only after 30 seconds.
- **Permissions are checked inside the server function** that mutates or reads, not in the route.
  Every query over requests takes a visibility.
- **Codecs never lose data silently.** A field that changes the result and has no equivalent is a
  400 naming the field. A harmless hint goes to `x-uprox-dropped-params`.
- Go dependencies point inwards: `domain` imports nothing from the module. Only `internal/postgres`
  may import pgx.
- **User-facing text of the console is a message** in `messages/{locale}/`, in every language, and is read
  with `m.key()` from `#lib/paraglide/messages.js`. Never call it at module scope: the server
  would keep the first reader's language. A sentence is one message, never glued from parts.
- Do not edit `src/lib/components/ui/`; the shadcn CLI regenerates it.

## Commands

- `just up`, `just dev`, `just gateway`: Postgres, console on 5173, gateway on 8080. Vite proxies
  `/v1` and `/v1beta` to the gateway.
- `just ci`: everything CI runs except the E2E suite (`just e2e`).
- Gateway tests against Postgres: set `UPROX_TEST_DSN`.

## Before releasing 1.0.0

- Each release candidate: raise `UPROX_VERSION` in the quick start of `README.md` to it.
- 1.0.0: remove `UPROX_VERSION` and the sentence explaining it from the quick start in `README.md`,
  then delete this section. The pin is needed only while `latest` is still 0.32.
