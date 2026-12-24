# uprox. The web app runs on pnpm scripts (see package.json); the recipes below are
# thin wrappers for the common ones.
#
# Shared recipes (image, up/down, version, release, …) live in .just/, copied from
# ~/coding/just-common. Edit them there and run `just sync-common`. Note that
# `just release` here cuts a stamp release (bump, commit, tag, push), and `just up`
# starts the local Postgres from compose.yaml.

import '.just/common.just'
import '.just/docker.just'
import '.just/release.just'

# Registry (ghcr.io/p-arndt) and target (last Dockerfile stage) keep the defaults.
IMAGE := "uprox"

# The gateway reads the same .env as the console.
set dotenv-load

# Start the console (needs `just up`; see `just gateway` for the LLM routes)
dev:
    pnpm dev

# Start the Go gateway with the settings from .env
gateway:
    cd gateway && SHUTDOWN_DELAY=0 go run ./cmd/gateway

# Type check (svelte-check)
check:
    pnpm check

# Unit tests and DB tests (PGlite, no server needed)
test:
    pnpm test:unit --run
    pnpm test:db

# Gateway tests; the Postgres tests run when UPROX_TEST_DSN is set
test-gateway:
    cd gateway && go vet ./... && go test -race ./... && golangci-lint run

# End-to-end tests (needs Go and a running Postgres; recreates the database e2e_uprox on it)
e2e:
    pnpm test:e2e

# What CI's verify job runs. The drift check and E2E run in CI only.
ci: check test-gateway
    pnpm lint
    just test
    pnpm build
