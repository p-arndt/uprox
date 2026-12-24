# Development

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

Create the first account at `/setup`, add a provider connection and create a token. The dev server proxies `/v1` and `/v1beta` to the gateway, so the base URL is `http://localhost:5173/v1`.

| Command              | What it does                                                                 |
| -------------------- | ---------------------------------------------------------------------------- |
| `pnpm seed`          | Fills an empty database with a demo company and weeks of traffic             |
| `pnpm example`       | Sends a request with `UPROX_TOKEN` from `.env`                               |
| `pnpm smoke [model]` | Checks models through all three APIs with text, streaming and a tool call    |
| `just ci`            | Everything CI runs except the end-to-end tests and the migration drift check |
| `just e2e`           | The end-to-end tests                                                         |

[ARCHITECTURE.md](ARCHITECTURE.md) explains the code, [SPEC.md](SPEC.md) defines the behaviour and [AGENTS.md](../AGENTS.md) lists the rules.
