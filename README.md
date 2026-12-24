<div align="center">

<img src="docs/uprox-logo.png" alt="uprox" width="350"/>

# uprox

</div>

uprox is a self-hosted LLM gateway: clients send OpenAI Responses, Anthropic Messages or Chat Completions requests to it with a uprox token, and it calls OpenAI, Anthropic, Google Gemini, Azure OpenAI, Ollama or an OpenAI-compatible endpoint with your provider key. A web console manages teams, projects, tokens, roles, limits, model prices and the request log.

It has two services that share one Postgres database: the **gateway** (Go, `gateway/`) serves all LLM traffic and the **console** (SvelteKit, repository root) does login, configuration and analytics.

## Quick start: development

You need Node 24 or newer, pnpm, Go 1.27, Docker and [just](https://github.com/casey/just).

```sh
cp .env.example .env    # then set BETTER_AUTH_SECRET, ENCRYPTION_KEY and INTERNAL_SECRET
pnpm install
just up                 # Postgres, plus a local OIDC provider and mail sink
pnpm dev                # console on http://localhost:5173
just gateway            # in a second terminal: gateway on :8080
```

```sh
openssl rand -base64 32   # ENCRYPTION_KEY
openssl rand -hex 32      # BETTER_AUTH_SECRET and INTERNAL_SECRET
```

Open the console before you start the gateway. The console runs the database migrations; the gateway waits 60 seconds for them and then exits.

In the console, create the first account at `/setup`, add a provider connection and create a token. The dev server proxies `/v1` and `/v1beta` to the gateway, so the base URL is `http://localhost:5173/v1`. Put the token into `UPROX_TOKEN` in `.env` and run `pnpm example`. `pnpm smoke [model …]` checks every model through all three APIs with text, streaming and a tool call.

## Quick start: production

[`compose.prod.yaml`](compose.prod.yaml) runs the console, the gateway and Postgres behind an existing Traefik on the external Docker network `proxy`.

1. Copy `.env.example` to `.env` next to the compose file.
2. Set `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `BETTER_AUTH_SECRET`, `ENCRYPTION_KEY` and `INTERNAL_SECRET`.
3. Set `UPROX_HOST=uprox.example.com` and `ORIGIN=https://uprox.example.com`. Pin `UPROX_VERSION`; it defaults to `latest`.
4. Set `TRUSTED_PROXIES` to the subnet of the `proxy` network, or the request log shows Traefik's address.
5. Run `docker compose -f compose.prod.yaml up -d` and open `https://uprox.example.com/setup`.

Traefik sends `/v1` and `/v1beta` to the gateway (port 8080) and everything else to the console (port 3000). The gateway's internal port 8081 is not routed. Clients use `https://uprox.example.com/v1`.

The compose file passes the gateway only the variables it lists. To change another gateway setting, such as `LOG_LEVEL` or `MAX_BODY_BYTES`, add it under the gateway's `environment`.

## Which route when

Each of the three generation routes accepts every text model, whatever the provider.

| Route                       | Use it for                                                         |
| --------------------------- | ------------------------------------------------------------------ |
| `POST /v1/responses`        | New code, agents, Codex-style clients. The default choice.         |
| `POST /v1/messages`         | Claude Code and the Anthropic SDK.                                 |
| `POST /v1/chat/completions` | Existing tools that speak only Chat Completions.                   |
| `/v1beta/…`                 | Google's GenAI SDK. Gemini models only, forwarded in their format. |

```ts
import OpenAI from 'openai';

const client = new OpenAI({ apiKey: process.env.UPROX_TOKEN, baseURL: process.env.UPROX_URL });
await client.responses.create({ model: 'claude-opus-5-6', input: 'Hello' });
```

When the provider speaks the client's format, the request is forwarded with only the model name rewritten (streaming Chat requests also get `stream_options.include_usage`). Otherwise uprox translates it, and refuses what it cannot translate instead of dropping it silently. Embeddings, images, transcription, files and realtime client secrets are also available. See [docs/API.md](docs/API.md) and [`examples/`](examples).

## Model names and aliases

- `gpt-6.2-sol`: a bare name. Of the connections that serve the model and that the token may use, the one with the highest priority wins, then the oldest.
- `azure-eu/gpt-6.2-sol`: a connection slug and a model. This forces the connection. The part before the first `/` counts as a slug only if such a connection exists.
- `smart`: an alias defined in the console, with an ordered list of targets. An alias wins over everything else. If a target cannot be reached or answers 408, 429 or 5xx before any output has been sent, the next one is tried.

`GET /v1/models` lists what the calling token may use.

## Limits and budgets

The hierarchy is organization, team, project, token. An environment is a label on a token, not a level. Each level can set:

| Limit                           | How the levels combine                    |
| ------------------------------- | ----------------------------------------- |
| Allowed models and connections  | A request must pass every list.           |
| Daily and monthly budget (USD)  | Each level is a pool; all must have room. |
| Requests per minute (per token) | The lowest value wins.                    |
| Response cache lifetime         | The nearest level that sets one wins.     |

A token can also be restricted to endpoints (text generation, embeddings, images, audio, files, realtime, model list).

Budgets use calendar days and months in UTC. A used-up budget answers `402` and names the level. Know these edges:

- **Models without a price do not count against budgets.** Their requests are logged without a cost. Add a price in the console.
- **Realtime sessions do not count against budgets.** The session runs between the client and the provider, so uprox never sees its usage.
- Image and transcription responses that report no token usage are not counted either.
- A request is let through while a pool is not yet used up, so the last one can take it over the limit. With several gateway replicas, requests in flight on other replicas can add to that.
- Rate limits use fixed one-minute windows, so a short burst can reach twice the limit. If the database cannot be asked, the request passes.
- If spend cannot be recorded, requests that have a budget get `503`.

Model prices come from a built-in list that is synced daily with LiteLLM's public list (`PRICE_SYNC="off"` stops that). Prices you set in the console take precedence. A model name is matched exactly, else by the longest price entry it starts with.

The response cache is off until a lifetime is set. It applies to embeddings and to text requests with `temperature: 0` or a `seed`. Entries are never shared between projects, and a cache hit costs nothing.

## Roles

A role is bound to a user on the organization, one team or one project, and applies to everything below that point. Rights only add up.

| Role      | Can                                               |
| --------- | ------------------------------------------------- |
| Owner     | Everything, including settings                    |
| Admin     | Everything except settings                        |
| Developer | See usage, requests and tokens; manage own tokens |
| Viewer    | See usage, requests and tokens                    |

Managing provider connections, prices, teams and settings needs an organization-wide binding.

Sign-in is by email and password or a single OIDC provider. Accounts are invite-only, except that OIDC sign-in creates unknown users unless you switch that off in the settings. Register `{ORIGIN}/api/auth/callback/oidc` as the redirect URL.

## Security

**Encrypted or hashed**

- Provider keys are stored with AES-256-GCM. Both services need the same `ENCRYPTION_KEY`.
- Tokens are stored as SHA-256 hashes. A token created as re-copyable also has an AES-256-GCM copy.

**Stored in plain form**

- The response cache, when enabled, holds model answers in Postgres until they expire.
- The request log holds, per request: time, route, team, project, token, environment, provider, connection, model, status, token counts, cost, latency, client IP and a short note such as why it was refused. It holds no prompts and no completions.
- Service logs hold request ids, routes, statuses, sizes, durations and IP addresses, no bodies and no credentials.

**Network**

- The internal API (port 8081) requires `INTERNAL_SECRET` and must never be public. It listens on `127.0.0.1` unless `INTERNAL_ADDR` says otherwise.
- `X-Forwarded-For` is believed only from the CIDRs in `TRUSTED_PROXIES`.
- `BLOCK_PRIVATE_UPSTREAMS=true` refuses providers on private and loopback addresses. It is off by default so that a local Ollama works. Link-local and cloud metadata addresses are always refused.

**Data at the provider**

- uprox forwards your requests as they are on passthrough. OpenAI stores Responses unless the request says `store: false`.
- Files uploaded through uprox belong to the uploading project; other projects cannot list, read or reference them. Stored responses are not separated this way: a token that knows a response id and may use the connection can continue it.

## Environment variables

[`.env.example`](.env.example) has the details and defaults.

| Service | Variable                                                                              | Purpose                                                                                          |
| ------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Both    | `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Database (required, port defaults to 5432)                                                       |
| Both    | `ENCRYPTION_KEY`                                                                      | 32 bytes, base64 (required)                                                                      |
| Both    | `INTERNAL_SECRET`                                                                     | Shared secret of the internal API, at least 32 characters                                        |
| Console | `IMPORT_POSTGRES_DB`                                                                  | The 0.32 database to import from, see [Upgrading to v1](#upgrading-to-v1)                        |
| Both    | `POSTGRES_POOL_MAX`                                                                   | Connections per process (10)                                                                     |
| Gateway | `SHUTDOWN_DELAY`                                                                      | Seconds to keep serving while the health check already fails (5, `0` turns it off)               |
| Gateway | `SHUTDOWN_TIMEOUT`                                                                    | Seconds to drain open requests (120)                                                             |
| Console | `ADDRESS_HEADER`, `XFF_DEPTH`                                                         | Client address behind a proxy (`X-Forwarded-For`, `1` for one proxy); the sign-in limit needs it |
| Console | `ORIGIN`, `BETTER_AUTH_SECRET`                                                        | Public URL and session secret                                                                    |
| Console | `ORG_NAME`                                                                            | Organization name, used on first setup                                                           |
| Console | `EMAIL_AUTH_DISABLED`                                                                 | Turn off password sign-in                                                                        |
| Console | `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`                                 | OIDC sign-in                                                                                     |
| Console | `OIDC_PROVIDER_NAME`, `OIDC_SCOPES`                                                   | Button label and scopes                                                                          |
| Console | `GATEWAY_INTERNAL_URL`                                                                | Internal API of the gateway                                                                      |
| Console | `PUBLIC_GATEWAY_URL`                                                                  | Gateway address shown in snippets (defaults to `ORIGIN`)                                         |
| Console | `PRICE_SYNC`, `PRICE_SYNC_URL`                                                        | Model price sync                                                                                 |
| Console | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`                       | Invitation and budget alert mail                                                                 |
| Console | `POSTGRES_STATEMENT_TIMEOUT_MS`                                                       | Query timeout (30000)                                                                            |
| Console | `ACCESS_LOG`                                                                          | `verbose` also logs asset and auth requests                                                      |
| Gateway | `LISTEN_ADDR`, `INTERNAL_ADDR`                                                        | Public (`:8080`) and internal (`127.0.0.1:8081`) listen address                                  |
| Gateway | `TRUSTED_PROXIES`, `BLOCK_PRIVATE_UPSTREAMS`                                          | See Security                                                                                     |
| Gateway | `MAX_JSON_BYTES`, `MAX_BODY_BYTES`                                                    | Largest JSON body (32 MiB) and largest upload (64 MiB)                                           |
| Gateway | `LOG_LEVEL`                                                                           | `debug`, `info`, `warn`, `error`                                                                 |
| Gateway | `POSTGRES_SSLMODE`                                                                    | libpq SSL mode (`prefer`)                                                                        |
| Gateway | `SCHEMA_WAIT_TIMEOUT`                                                                 | Seconds to wait for the migrations at start (60)                                                 |
| Compose | `UPROX_HOST`, `UPROX_VERSION`, `TRAEFIK_CERTRESOLVER`                                 | Production compose file                                                                          |
| Dev     | `GATEWAY_URL`                                                                         | Where the Vite dev server proxies to                                                             |
| Dev     | `UPROX_TOKEN`, `UPROX_URL`                                                            | Used by `examples/`                                                                              |
| Dev     | `UPROX_TEST_DSN`                                                                      | Enables the gateway's Postgres tests                                                             |

## Several replicas

Gateway and console can each run more than once. Rate limits, spend, sessions and configuration are shared through Postgres.

To update without an interruption, replace one replica after the other:

- Let the load balancer check `/healthz` more often than `SHUTDOWN_DELAY`. A stopping gateway fails that check first, still serves for that long, and then finishes its open streams.
- Give the container more time to stop than `SHUTDOWN_DELAY` plus `SHUTDOWN_TIMEOUT` plus 8 seconds for the accounting.
- The first new console applies the migrations while the old replicas still run.

## Upgrading to v1

**v1 needs a new, empty database**, because the console refuses to start on a 0.x one. It can import the configuration of a 0.32 installation on its first start. The old database is only read, so going back means starting the old version on it again.

1. Update to 0.32.0 if you run an older version, then stop uprox and back up the database.
2. Create a database next to the old one:

   ```bash
   docker compose exec postgres sh -c 'createdb -U "$POSTGRES_USER" uprox_v1'
   ```

3. In `.env`, set `POSTGRES_DB` to `uprox_v1` and `IMPORT_POSTGRES_DB` to the name of the old database. Keep `ENCRYPTION_KEY`, and add the variables that are new in v1.
4. Start v1 and read the `[import]` lines in the console's log. They name what needs a look, and the audit log keeps them.
5. Remove `IMPORT_POSTGRES_DB`.

Users, provider keys and tokens keep working. A service becomes a project, and presets are merged into the projects and tokens that used them. The request history, sessions, revoked tokens and deleted services stay behind. [docs/SPEC.md](docs/SPEC.md) (4.3) lists every rule.

One thing is stricter in v1: where a budget applies, a model without a price is refused. Add missing prices under Models. To start without the import, leave `IMPORT_POSTGRES_DB` unset.

The SSO redirect URL is now `{ORIGIN}/api/auth/callback/oidc`; update it at your OIDC provider.

Clients may also need changes: the routes under `/openai`, `/model/info` without `/v1`, `/v1/realtime/sessions`, `/v1/realtime/transcription_sessions` and the admin REST API no longer exist.

## Development

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains the code, [docs/SPEC.md](docs/SPEC.md) defines the behaviour and [AGENTS.md](AGENTS.md) lists the rules. `just ci` runs everything CI runs except the end-to-end tests (`just e2e`) and the migration drift check.
