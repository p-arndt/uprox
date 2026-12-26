# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## 1.0.0 - 2026-12-26

### Added

- Address a specific connection in the model name, such as `azure-eu/gpt-6.2-sol`
- `compose.quickstart.yaml` to try uprox on one machine without a domain
- Forgotten passwords can be reset: by email from the login page, or with a link an owner or admin creates. Everyone can change their own password under Account
- Model aliases with fallback: when a provider fails, the next model in the list answers
- Delete requests automatically after a number of days, under Settings > Request log. Without a period they are kept, as before
- Responses, Messages and Chat Completions work with every text model. uprox translates when the provider speaks another API
- Rolling updates without failed requests: a stopping gateway keeps serving for `SHUTDOWN_DELAY` seconds and finishes open streams
- Teams, and the roles owner, admin, developer and viewer on the organization, a team or a project
- The console speaks English, German, French, Spanish, Italian and Dutch. It follows the browser, and the account menu and the sign-in page change it
- The usage page shows trends in its figures and compares calendar periods, such as this month with the same days of last month
- uprox is now licensed under the MIT license
- Usage by peak hours, speed and errors, with bar, area and line charts

### Changed

- **Breaking:** Services are now projects, which belong to teams. Presets are gone; limits are set on the organization, team, project or token, and a lower level can only narrow what it inherits
- **Breaking:** The SSO redirect URL is now `{ORIGIN}/api/auth/callback/oidc`. Update it at your OIDC provider
- **Breaking:** uprox 1 needs a new, empty database and does not start on a 0.x one. Set `IMPORT_POSTGRES_DB` to import users, provider keys, tokens, limits, settings and the request log from 0.32 on the first start. See the [upgrade guide](https://github.com/p-arndt/uprox/blob/main/docs/DEPLOYMENT.md#upgrading-to-v1)
- **Breaking:** uprox now runs as two services, the console (`uprox`) and the gateway (`uprox-gateway`). Route `/v1` and `/v1beta` to the gateway and set the new `INTERNAL_SECRET`
- **Breaking:** Where a budget applies, models without a price and realtime sessions are refused with 402. Ollama is exempt
- The sign-in, setup, invitation and password pages have a new, animated look
- The console is redesigned, with new overview, usage, request, project and model pages in light and dark
- The gateway is rewritten in Go and can run as several replicas

### Removed

- **Breaking:** The admin REST API, the routes under `/openai`, `/model/info` without `/v1`, `/v1/realtime/sessions` and `/v1/realtime/transcription_sessions`

### Security

- Strangers could create an account through an encoded `/setup` path, even after setup was complete. This affects 0.32.0 and earlier, so update installations that are reachable from the internet

## 1.0.0-rc.4 - 2026-12-26

### Added

- Address a specific connection in the model name, such as `azure-eu/gpt-6.2-sol`
- `compose.quickstart.yaml` to try uprox on one machine without a domain
- Forgotten passwords can be reset: by email from the login page, or with a link an owner or admin creates. Everyone can change their own password under Account
- Model aliases with fallback: when a provider fails, the next model in the list answers
- Delete requests automatically after a number of days, under Settings > Request log. Without a period they are kept, as before
- Responses, Messages and Chat Completions work with every text model. uprox translates when the provider speaks another API
- Rolling updates without failed requests: a stopping gateway keeps serving for `SHUTDOWN_DELAY` seconds and finishes open streams
- Teams, and the roles owner, admin, developer and viewer on the organization, a team or a project
- The console speaks English, German, French, Spanish, Italian and Dutch. It follows the browser, and the account menu and the sign-in page change it
- The usage page shows trends in its figures and compares calendar periods, such as this month with the same days of last month
- uprox is now licensed under the MIT license
- Usage by peak hours, speed and errors, with bar, area and line charts

### Changed

- **Breaking:** Services are now projects, which belong to teams. Presets are gone; limits are set on the organization, team, project or token, and a lower level can only narrow what it inherits
- **Breaking:** The SSO redirect URL is now `{ORIGIN}/api/auth/callback/oidc`. Update it at your OIDC provider
- **Breaking:** uprox 1 needs a new, empty database and does not start on a 0.x one. Set `IMPORT_POSTGRES_DB` to import users, provider keys, tokens, limits, settings and the request log from 0.32 on the first start. See the [upgrade guide](https://github.com/p-arndt/uprox/blob/main/docs/DEPLOYMENT.md#upgrading-to-v1)
- **Breaking:** uprox now runs as two services, the console (`uprox`) and the gateway (`uprox-gateway`). Route `/v1` and `/v1beta` to the gateway and set the new `INTERNAL_SECRET`
- **Breaking:** Where a budget applies, models without a price and realtime sessions are refused with 402. Ollama is exempt
- The sign-in, setup, invitation and password pages have a new, animated look
- The console is redesigned, with new overview, usage, request, project and model pages in light and dark
- The gateway is rewritten in Go and can run as several replicas

### Removed

- **Breaking:** The admin REST API, the routes under `/openai`, `/model/info` without `/v1`, `/v1/realtime/sessions` and `/v1/realtime/transcription_sessions`

### Security

- Strangers could create an account through an encoded `/setup` path, even after setup was complete. This affects 0.32.0 and earlier, so update installations that are reachable from the internet

## 1.0.0-rc.3 - 2026-12-25

### Added

- Address a specific connection in the model name, such as `azure-eu/gpt-6.2-sol`
- `compose.quickstart.yaml` to try uprox on one machine without a domain
- Forgotten passwords can be reset: by email from the login page, or with a link an owner or admin creates. Everyone can change their own password under Account
- Model aliases with fallback: when a provider fails, the next model in the list answers
- Delete requests automatically after a number of days, under Settings > Request log. Without a period they are kept, as before
- Responses, Messages and Chat Completions work with every text model. uprox translates when the provider speaks another API
- Rolling updates without failed requests: a stopping gateway keeps serving for `SHUTDOWN_DELAY` seconds and finishes open streams
- Teams, and the roles owner, admin, developer and viewer on the organization, a team or a project
- uprox is now licensed under the MIT license
- Usage by peak hours, speed and errors, with bar, area and line charts

### Changed

- **Breaking:** Services are now projects, which belong to teams. Presets are gone; limits are set on the organization, team, project or token, and a lower level can only narrow what it inherits
- **Breaking:** The SSO redirect URL is now `{ORIGIN}/api/auth/callback/oidc`. Update it at your OIDC provider
- **Breaking:** uprox 1 needs a new, empty database and does not start on a 0.x one. Set `IMPORT_POSTGRES_DB` to import users, provider keys, tokens, limits, settings and the request log from 0.32 on the first start. See the [upgrade guide](https://github.com/p-arndt/uprox/blob/main/docs/DEPLOYMENT.md#upgrading-to-v1)
- **Breaking:** uprox now runs as two services, the console (`uprox`) and the gateway (`uprox-gateway`). Route `/v1` and `/v1beta` to the gateway and set the new `INTERNAL_SECRET`
- **Breaking:** Where a budget applies, models without a price and realtime sessions are refused with 402. Ollama is exempt
- The sign-in, setup, invitation and password pages have a new, animated look
- The console is redesigned, with new overview, usage, request, project and model pages in light and dark
- The gateway is rewritten in Go and can run as several replicas

### Removed

- **Breaking:** The admin REST API, the routes under `/openai`, `/model/info` without `/v1`, `/v1/realtime/sessions` and `/v1/realtime/transcription_sessions`

### Security

- Strangers could create an account through an encoded `/setup` path, even after setup was complete. This affects 0.32.0 and earlier, so update installations that are reachable from the internet

## 1.0.0-rc.2 - 2026-12-24

### Added

- Address a specific connection in the model name, such as `azure-eu/gpt-6.2-sol`
- `compose.quickstart.yaml` to try uprox on one machine without a domain
- Model aliases with fallback: when a provider fails, the next model in the list answers
- Responses, Messages and Chat Completions work with every text model. uprox translates when the provider speaks another API
- Rolling updates without failed requests: a stopping gateway keeps serving for `SHUTDOWN_DELAY` seconds and finishes open streams
- Teams, and the roles owner, admin, developer and viewer on the organization, a team or a project
- uprox is now licensed under the MIT license
- Usage by peak hours, speed and errors, with bar, area and line charts

### Changed

- **Breaking:** Services are now projects, which belong to teams. Presets are gone; limits are set on the organization, team, project or token, and a lower level can only narrow what it inherits
- **Breaking:** The SSO redirect URL is now `{ORIGIN}/api/auth/callback/oidc`. Update it at your OIDC provider
- **Breaking:** uprox 1 needs a new, empty database and does not start on a 0.x one. Set `IMPORT_POSTGRES_DB` to import users, provider keys, tokens, limits, settings and the request log from 0.32 on the first start. See the [upgrade guide](https://github.com/p-arndt/uprox/blob/main/docs/DEPLOYMENT.md#upgrading-to-v1)
- **Breaking:** uprox now runs as two services, the console (`uprox`) and the gateway (`uprox-gateway`). Route `/v1` and `/v1beta` to the gateway and set the new `INTERNAL_SECRET`
- **Breaking:** Where a budget applies, models without a price and realtime sessions are refused with 402. Ollama is exempt
- The console is redesigned, with new overview, usage, request, project and model pages in light and dark
- The gateway is rewritten in Go and can run as several replicas

### Removed

- **Breaking:** The admin REST API, the routes under `/openai`, `/model/info` without `/v1`, `/v1/realtime/sessions` and `/v1/realtime/transcription_sessions`

### Security

- Strangers could create an account through an encoded `/setup` path, even after setup was complete. This affects 0.32.0 and earlier, so update installations that are reachable from the internet

## 1.0.0-rc.1 - 2026-12-24

### Added

- Address a specific connection in the model name, such as `azure-eu/gpt-6.2-sol`
- `compose.quickstart.yaml` to try uprox on one machine without a domain
- Model aliases with fallback: when a provider fails, the next model in the list answers
- Responses, Messages and Chat Completions work with every text model. uprox translates when the provider speaks another API
- Rolling updates without failed requests: a stopping gateway keeps serving for `SHUTDOWN_DELAY` seconds and finishes open streams
- Teams, and the roles owner, admin, developer and viewer on the organization, a team or a project
- uprox is now licensed under the MIT license
- Usage by peak hours, speed and errors, with bar, area and line charts

### Changed

- **Breaking:** Services are now projects, which belong to teams. Presets are gone; limits are set on the organization, team, project or token, and a lower level can only narrow what it inherits
- **Breaking:** The SSO redirect URL is now `{ORIGIN}/api/auth/callback/oidc`. Update it at your OIDC provider
- **Breaking:** uprox 1 needs a new, empty database and does not start on a 0.x one. Set `IMPORT_POSTGRES_DB` to import users, provider keys, tokens, limits and settings from 0.32 on the first start. See the [upgrade guide](https://github.com/p-arndt/uprox/blob/main/docs/DEPLOYMENT.md#upgrading-to-v1)
- **Breaking:** uprox now runs as two services, the console (`uprox`) and the gateway (`uprox-gateway`). Route `/v1` and `/v1beta` to the gateway and set the new `INTERNAL_SECRET`
- **Breaking:** Where a budget applies, models without a price and realtime sessions are refused with 402. Ollama is exempt
- The console is redesigned, with new overview, usage, request, project and model pages in light and dark
- The gateway is rewritten in Go and can run as several replicas

### Removed

- **Breaking:** The admin REST API, the routes under `/openai`, `/model/info` without `/v1`, `/v1/realtime/sessions` and `/v1/realtime/transcription_sessions`

### Security

- Strangers could create an account through an encoded `/setup` path, even after setup was complete. This affects 0.32.0 and earlier, so update installations that are reachable from the internet

## 0.32.0 - 2026-12-02

### Added

- Anthropic Messages API: POST /v1/messages and /v1/messages/count_tokens pass through to Anthropic models (x-api-key auth, streaming, cost tracking), so Claude Code and Anthropic SDKs can use uprox

## 0.31.0 - 2026-12-01

### Added

- Serve a LiteLLM-compatible GET /v1/model/info (also /model/info): the token's models with the per-token USD price uprox bills them at

## 0.30.0 - 2026-11-25

### Added

- Backfill the cost of requests recorded without a price once their model has one, from the Model Prices page
- Keep default model prices current from LiteLLM's public price list (daily; turn off with PRICE_SYNC=off)
- Set a long-context threshold per model, so Claude Haiku 5.5 bills its higher rates above 100k prompt tokens
- Refresh prices from LiteLLM on demand with a button on the Model Prices page

### Fixed

- Add or correct default prices for Claude Fable/Mythos 5.1–5.2, Sonnet 5.5, Haiku 5.5, GPT-6.1/6.2, GPT-5.6 Sol, GPT-4.1/o3 cache reads and Gemini 4

## 0.29.1 - 2026-11-22

### Fixed

- Anthropic keys now pass the connection test and model listing, which failed with anthropic-version: header is required.

## 0.29.0 - 2026-11-06

### Added

- Make startup and shutdown safe for multiple replicas
- Share gateway and login rate limits across replicas via Postgres

## 0.28.2 - 2026-11-03

### Fixed

- Update vulnerable dependencies

## 0.28.1 - 2026-10-24

### Fixed

- Rebuild on Node 24.22.1, which fixes the Brotli decoder RCE (CVE-2026-111497)

## 0.28.0 - 2026-09-25

### Added

- Prices for GPT-6 (astra, sol, luna) and Claude Opus 5.5
- Provider keys are tested against the upstream when they are saved
- Services and tokens redesign: service pages list their tokens and issue new ones, token and service pages show the settings that actually apply and where they come from, and the tokens table can be searched, filtered, grouped and sorted
- Token editing: an endpoint access picker, new services right from the token dialog, edit/revoke/delete on the token page, and expiry can be changed later

### Changed

- Breaking for API users: service and preset names must be unique (409 otherwise), and gateway denials are logged as `gateway.<endpoint>` with status `deny` instead of `policy.deny`
- Dashboard polish: every save gives feedback, the cost analysis is the start page, presets show where they are used, allowed models suggest known ids, and the audit log filters on the server

### Fixed

- Invited people who sign up with a new account now join the organisation; the token dialogs no longer submit twice or lose the one-time secret on Escape

## 0.27.1 - 2026-09-21

### Fixed

- Enhance Azure v1 query handling and add multipart upstream URL logic

## 0.27.0 - 2026-09-15

### Added

- Database pool size and statement timeout are configurable with `POSTGRES_POOL_MAX` (default 10) and `POSTGRES_STATEMENT_TIMEOUT_MS` (default 30000)
- SSO sign-up setting: when it is off, only invited users and the first account can sign up through SSO, and the login page explains a refused sign-in

### Changed

- Navigation: Providers sits next to Machine Tokens, Audit Log moved to Monitor, and Governance is now called Configure
- Service and token forms group inline limits and access into collapsible sections
- Settings are cached for up to 5 seconds, so other instances can take that long to pick up a change
- Usage and cost analysis pages load faster: query results are cached, secondary panels stream in after the headline, and latency percentiles are cheaper to compute

### Removed

- Breaking: migration 0019 drops the `request_trace` and `trace_span` tables, so captured traces are deleted on upgrade; export them first if you need them
- Breaking: request tracing is gone: the trace viewer, the OTLP endpoint `/v1/traces` and the tracing switches on settings, policies, services and tokens. The `x-uprox-trace-id`, `x-uprox-session-id`, `x-uprox-metadata` and `x-uprox-meta-*` headers and the `tracingEnabled` API field are ignored

### Fixed

- `budget_alert_state` has a primary key (migration 0017)
- Budget status takes budgets set directly on a service into account
- Cancelling a request now cancels the upstream provider call, model listing included, and is audited as 499; streamed responses are passed through without buffering
- Deleting a provider secret or a policy is recorded in the audit log, and a new token is written together with its audit entry
- Native Gemini routes under `/v1beta` return the gateway JSON 404 for unknown paths and are no longer blocked by the dashboard CSRF check
- The admin API validates policy and pricing update bodies and rejects malformed ones
- The usage empty state shows the selected range, and chart axes keep compact cost labels
