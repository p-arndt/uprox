# Environment variables

[`.env.example`](../.env.example) has the details and defaults.

| Service | Variable                                                                              | Purpose                                                                                          |
| ------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Both    | `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Database (required, port defaults to 5432)                                                       |
| Both    | `ENCRYPTION_KEY`                                                                      | 32 bytes, base64 (required)                                                                      |
| Both    | `INTERNAL_SECRET`                                                                     | Shared secret of the internal API, at least 32 characters                                        |
| Both    | `POSTGRES_POOL_MAX`                                                                   | Connections per process (10)                                                                     |
| Gateway | `SHUTDOWN_DELAY`                                                                      | Seconds to keep serving while the health check already fails (5, `0` turns it off)               |
| Gateway | `SHUTDOWN_TIMEOUT`                                                                    | Seconds to drain open requests (120)                                                             |
| Console | `ADDRESS_HEADER`, `XFF_DEPTH`                                                         | Client address behind a proxy (`X-Forwarded-For`, `1` for one proxy); the sign-in limit needs it |
| Console | `ORIGIN`, `BETTER_AUTH_SECRET`                                                        | Public URL and session secret                                                                    |
| Console | `ORG_NAME`                                                                            | Organization name, used on first setup                                                           |
| Console | `IMPORT_POSTGRES_DB`                                                                  | The 0.32 database to import from, see [Upgrading](DEPLOYMENT.md#upgrading-to-v1)                 |
| Console | `EMAIL_AUTH_DISABLED`                                                                 | Turn off password sign-in                                                                        |
| Console | `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`                                 | OIDC sign-in                                                                                     |
| Console | `OIDC_PROVIDER_NAME`, `OIDC_SCOPES`                                                   | Button label and scopes                                                                          |
| Console | `GATEWAY_INTERNAL_URL`                                                                | Internal API of the gateway                                                                      |
| Console | `PUBLIC_GATEWAY_URL`                                                                  | Gateway address shown in snippets (defaults to `ORIGIN`)                                         |
| Console | `PRICE_SYNC`, `PRICE_SYNC_URL`                                                        | Model price sync                                                                                 |
| Console | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`                       | Invitation, password and alert mail                                                              |
| Console | `POSTGRES_STATEMENT_TIMEOUT_MS`                                                       | Query timeout (30000)                                                                            |
| Console | `ACCESS_LOG`                                                                          | `verbose` also logs asset and auth requests                                                      |
| Gateway | `LISTEN_ADDR`, `INTERNAL_ADDR`                                                        | Public (`:8080`) and internal (`127.0.0.1:8081`) listen address                                  |
| Gateway | `TRUSTED_PROXIES`, `BLOCK_PRIVATE_UPSTREAMS`                                          | See [Security](SECURITY.md)                                                                      |
| Gateway | `MAX_JSON_BYTES`, `MAX_BODY_BYTES`                                                    | Largest JSON body (32 MiB) and largest upload (64 MiB)                                           |
| Gateway | `LOG_LEVEL`                                                                           | `debug`, `info`, `warn`, `error`                                                                 |
| Gateway | `POSTGRES_SSLMODE`                                                                    | libpq SSL mode (`prefer`)                                                                        |
| Gateway | `SCHEMA_WAIT_TIMEOUT`                                                                 | Seconds to wait for the migrations at start (60)                                                 |
| Compose | `UPROX_HOST`, `UPROX_VERSION`, `TRAEFIK_CERTRESOLVER`                                 | Production compose file                                                                          |
| Dev     | `GATEWAY_URL`                                                                         | Where the Vite dev server proxies to                                                             |
| Dev     | `UPROX_TOKEN`, `UPROX_URL`                                                            | Used by `examples/`                                                                              |
| Dev     | `UPROX_TEST_DSN`                                                                      | Enables the gateway's Postgres tests                                                             |
