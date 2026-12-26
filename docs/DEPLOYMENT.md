# Deployment

The [README](../README.md#quick-start) has a stack for one machine. This page covers a server with a domain, several replicas and the upgrade from 0.x. The images are built for `linux/amd64`.

## Behind Traefik

[`compose.prod.yaml`](../compose.prod.yaml) runs the console, the gateway and Postgres behind an existing Traefik on the external Docker network `proxy`.

1. Copy `.env.example` to `.env` next to the compose file.
2. Set `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `BETTER_AUTH_SECRET`, `ENCRYPTION_KEY` and `INTERNAL_SECRET`.
3. Set `UPROX_HOST=uprox.example.com` and `ORIGIN=https://uprox.example.com`. Pin `UPROX_VERSION`; it defaults to `latest`.
4. Set `TRUSTED_PROXIES` to the subnet of the `proxy` network, or the request log shows Traefik's address.
5. Run `docker compose -f compose.prod.yaml up -d` and open `https://uprox.example.com/setup`.

Traefik sends `/v1` and `/v1beta` to the gateway (port 8080) and everything else to the console (port 3000). The gateway's internal port 8081 is not routed. Clients use `https://uprox.example.com/v1`.

The compose file passes the gateway only the variables it lists. To change another gateway setting, such as `LOG_LEVEL` or `MAX_BODY_BYTES`, add it under the gateway's `environment`.

### Another reverse proxy

Send `/v1` and `/v1beta` to the gateway (port 8080) and everything else to the console (port 3000). Do not buffer responses, or streams arrive in one piece. Set `TRUSTED_PROXIES` for the gateway, and `ADDRESS_HEADER` and `XFF_DEPTH` for the console, so that both see the client's address.

## Several replicas

Gateway and console can each run more than once. Rate limits, spend, sessions and configuration are shared through Postgres.

To update without an interruption, replace one replica after the other:

- Let the load balancer check `/healthz` more often than `SHUTDOWN_DELAY`. A stopping gateway fails that check first, still serves for that long, and then finishes its open streams.
- Give the container more time to stop than `SHUTDOWN_DELAY` plus `SHUTDOWN_TIMEOUT` plus 8 seconds for the accounting.
- The first new console applies the migrations while the old replicas still run.

## Upgrading to v1

**v1 needs a new, empty database**, because the console refuses to start on a 0.x one. It can import the configuration and the request log of a 0.32 installation on its first start. The old database is only read, so going back means starting the old version on it again.

1. Update to 0.32.0 if you run an older version, then stop uprox and back up the database.
2. Create a database next to the old one:

   ```bash
   docker compose exec postgres sh -c 'createdb -U "$POSTGRES_USER" uprox_v1'
   ```

3. In `.env`, set `POSTGRES_DB` to `uprox_v1` and `IMPORT_POSTGRES_DB` to the name of the old database. Keep `ENCRYPTION_KEY`, and add the variables that are new in v1.
4. Start v1 and read the `[import]` lines in the console's log. They name what needs a look, and the audit log keeps them.
5. Remove `IMPORT_POSTGRES_DB`.

Users, provider keys and tokens keep working. A service becomes a project, and presets are merged into the projects and tokens that used them. Usage and Requests show the old requests too; copying a long history can take a few minutes, and the console answers only afterwards. Sessions and the old audit log stay behind. [docs/SPEC.md](SPEC.md) (4.3) lists every rule.

One thing is stricter in v1: where a budget applies, a model without a price is refused. Add missing prices under Models. To start without the import, leave `IMPORT_POSTGRES_DB` unset.

The SSO redirect URL is now `{ORIGIN}/api/auth/callback/oidc`; update it at your OIDC provider.

Clients may also need changes: the routes under `/openai`, `/model/info` without `/v1`, `/v1/realtime/sessions`, `/v1/realtime/transcription_sessions` and the admin REST API no longer exist.
