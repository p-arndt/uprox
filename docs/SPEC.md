# uprox v1 specification

Status: from the interview on 2026-12-23. Baseline is v0.32.0 (origin/main).

## 1. Decisions

| Topic          | Decision                                                                                     |
| -------------- | -------------------------------------------------------------------------------------------- |
| Audience       | Companies that need fine-grained rights, and single users who only want a token              |
| Gateway        | Rewritten in Go. Owns all LLM traffic                                                        |
| Console        | Stays SvelteKit. Owns login, SSO, configuration and analytics                                |
| Database       | One Postgres, shared by both. Drizzle in the console owns the schema and migrations          |
| Generation API | `/v1/responses`, `/v1/messages` and `/v1/chat/completions` all accept **every** text model   |
| Preferred API  | `/v1/responses`. Docs and snippets lead with it. Chat Completions stays for existing clients |
| Hierarchy      | Organization > Team > Project > Token. An environment is a label on a token, not a level     |
| Admin API      | None in v1. Returns later as `/api/v1` with its own admin keys                               |
| Compatibility  | Everything may break. No route aliases. The configuration of 0.32 can be imported once (4.3) |
| Redesign       | `feat/redesign` is not merged. The branch stays, so single pieces can be reused              |

## 2. Gateway API

### 2.1 Three formats, every model

A client picks the format its SDK speaks. The model name alone decides the provider.

| Route                       | Format             | Models          | Use it for                             |
| --------------------------- | ------------------ | --------------- | -------------------------------------- |
| `POST /v1/responses`        | OpenAI Responses   | all text models | new code, agents, Codex-style clients  |
| `POST /v1/messages`         | Anthropic Messages | all text models | Claude Code, Anthropic SDK             |
| `POST /v1/chat/completions` | OpenAI Chat        | all text models | existing tools that know nothing newer |

Example: Claude through the OpenAI SDK, and GPT through the Anthropic SDK, with the same uprox token.

```ts
await openai.responses.create({ model: 'claude-opus-5-6', input: 'Hello' });
await anthropic.messages.create({ model: 'gpt-6.2-sol', max_tokens: 500, messages });
```

### 2.2 Other routes

| Route                                                   | Providers                                    |
| ------------------------------------------------------- | -------------------------------------------- |
| `GET /v1/models`                                        | all; only models the token may use           |
| `GET /v1/model/info`                                    | all; LiteLLM-compatible prices (since v0.31) |
| `POST /v1/messages/count_tokens`                        | Anthropic; 400 for other models              |
| `POST /v1/embeddings`                                   | every provider with embeddings               |
| `POST /v1/images/generations`, `/v1/images/edits`       | providers that implement it                  |
| `POST /v1/audio/transcriptions`                         | providers that implement it                  |
| `/v1/files`, `/v1/files/{id}`, `/v1/files/{id}/content` | OpenAI                                       |
| `POST /v1/realtime/client_secrets`                      | providers that implement it                  |
| `/v1beta/models`, `/v1beta/models/{model}:{method}`     | Gemini only, native passthrough              |
| `GET /healthz`                                          | none                                         |

- `GET /v1/models` answers in the OpenAI shape, or in the Anthropic shape when the request carries an `anthropic-version` header.
- **Removed:** everything under `/openai`, `/model/info`, `/v1/realtime/sessions` and `/v1/realtime/transcription_sessions`. Azure OpenAI stays as an upstream provider.
- A token is accepted as `Authorization: Bearer`, `x-api-key` or `x-goog-api-key`.

### 2.3 Model names

1. `gpt-6.2-sol`: the bare name. uprox picks the connection by the rules in 2.4.
2. `azure-eu/gpt-6.2-sol`: the slug of a provider connection, then the model. Forces that connection.
3. `smart`: an alias defined in the console, with an ordered list of targets (phase 5).

The part before the first `/` counts as a connection only if a connection with that slug exists. Otherwise the whole string is the model name, so upstream names such as `meta-llama/llama-4` keep working.

`GET /v1/models` lists the bare name once per model, plus the qualified names of every model that more than one connection serves.

### 2.4 Choosing a connection

1. An exact alias wins.
2. Then an explicit connection slug.
3. Otherwise, take the connections that serve the model and that the token may use. The highest `priority` wins, the oldest breaks ties.
4. No match is a `404` in the caller's error format, naming the model.

### 2.5 Passthrough or translation

```
client format ──► same format as the provider? ──yes──► passthrough: body untouched except model name
                            │
                            no
                            ▼
              decode ──► canonical request ──► encode for the provider
              client ◄── canonical events  ◄── decode the provider stream
```

- **Canonical form:** typed items and events modelled on the Responses API: messages, reasoning, function calls, function results. It is the richest of the three, so the other two map into it with the least loss.
- **Cost:** each format needs one decoder and one encoder, not one translator per pair.
- **Native formats:** OpenAI and Azure speak Responses and Chat. Anthropic speaks Messages. Gemini speaks its own API. Ollama and custom endpoints speak Chat, and Responses if the connection is marked so.
- **Passthrough is the default whenever it is possible.** New provider fields then work without a uprox release.
- **Exception: function tools in Chat Completions.** From GPT-5.4 on, OpenAI refuses them while the model reasons, which GPT-5.6 and later do by default. uprox sends such a request to the Responses API and translates the answer back. Requests that Chat accepts, such as `reasoning_effort: "none"` where the model offers it, stay on passthrough.

### 2.6 What cannot be translated

Losing data silently is a bug. The gateway applies three rules:

| Case                                                                   | Behaviour                                                           |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------- |
| The field changes the result and the target has no equivalent          | `400` naming the field                                              |
| The field is only a hint (`metadata`, `service_tier`, `cache_control`) | dropped, and listed in the `x-uprox-dropped-params` response header |
| The field has a near equivalent (`reasoning.effort`, thinking budget)  | mapped by a table that lives next to the encoder and is tested      |

Specific cases:

- **Function tools** work everywhere. **Hosted tools** (web search, code interpreter, computer use) work on passthrough only, otherwise `400`.
- **Custom tools of the Responses API** (free text input, such as Codex's `apply_patch`) become a function with one string parameter, and the call is turned back into a custom tool call. No other format can enforce a grammar, so it is added to the tool's description.
- **Tool namespaces of the Responses API** are flattened to `namespace__tool`, and calls get their namespace back. The description of the namespace goes to its first tool.
- **JSON mode without a schema** does not exist at Anthropic: structured outputs need a schema that lists every key, and the newest models refuse a forced tool. uprox asks for JSON in the system prompt and removes a Markdown code fence around the answer. The answer is not validated.
- **`previous_response_id`, `conversation` and an explicit `store: true`** work only on passthrough to a provider that stores responses. Otherwise `400`: uprox does not store prompts, so clients send the full history.
- **A stored response** lives on one connection. A request with `previous_response_id` should name the connection slug when several connections serve the model.
- **Reasoning** returns with its signature or encrypted content, so multi-turn tool use works. These blobs belong to one provider. They are dropped when the conversation moves to another.
- **`max_tokens`** is required by Anthropic. When a Responses or Chat request omits its limit, uprox fills in the model's maximum from the catalog.

### 2.7 How others do it

| Gateway    | Approach                                                                                                                                                            |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LiteLLM    | Responses and Messages for all its providers. Bridges to Chat Completions where a provider has no Responses API ([docs](https://docs.litellm.ai/docs/response_api)) |
| Portkey    | Both formats across providers. Unsupported Messages parameters are dropped silently ([docs](https://portkey.ai/docs/product/ai-gateway/messages-api))               |
| OpenRouter | Responses is stateless: `previous_response_id` and `store: true` return `400` ([docs](https://openrouter.ai/docs/api/reference/responses/overview))                 |
| Vercel     | Responses, Messages and Chat, with `provider/model` names ([docs](https://vercel.com/docs/ai-gateway/sdks-and-apis))                                                |
| Bifrost    | Written in Go. Translates each format to one internal schema ([repo](https://github.com/maximhq/bifrost))                                                           |

uprox takes the internal schema from Bifrost, the stateless rule from OpenRouter and the names from Vercel. It differs from Portkey by never dropping parameters silently.

### 2.8 Errors

Every error uses the format of the route: OpenAI, Anthropic or Gemini.

| Status | Meaning                                                |
| ------ | ------------------------------------------------------ |
| `400`  | invalid body, or a field the target cannot serve       |
| `401`  | missing, unknown, expired or revoked token             |
| `402`  | a budget is used up; the message names the level       |
| `403`  | the token may not use this model or endpoint           |
| `404`  | unknown model                                          |
| `429`  | rate limit, with `Retry-After`                         |
| `502`  | the provider is unreachable or misconfigured           |
| `503`  | the gateway cannot record spend for a budgeted request |

Provider errors keep their status. Every response carries `x-uprox-request-id`.

## 3. Architecture

```
             ┌─ /v1, /v1beta ───► gateway (Go) ──► OpenAI, Anthropic, Gemini, Azure, …
Traefik ─────┤                    ▲
             │                    │ /internal
             └─ everything else ─► console (SvelteKit)

Both services connect to the same Postgres.
```

- **Repository:** the Go module lives in `gateway/`. The SvelteKit app stays at the root. Two images, one version.
- **Ownership:** the console writes configuration. The gateway writes `request_log`, `spend_counter`, `rate_limit_window`, `response_cache`, `provider_file` and `token.last_used_at`. The console touches `request_log` in two cases: its price backfill adds costs to unpriced rows, and its retention sweep deletes old ones (4.4).
- **Limits exist once, in Go.** The console asks `GET /internal/tokens/{id}/effective` to show the limits and where each comes from. `POST /internal/connections/{id}/test` tests a provider key.
- **`/internal`** listens on its own port, needs a shared secret and is never routed by Traefik.
- **Secrets:** provider keys stay AES-256-GCM encrypted in the current `iv.authTag.ciphertext` format. Both services share `ENCRYPTION_KEY`.
- **Files:** all projects behind an OpenAI connection share one account. `provider_file` records which project uploaded a file, and the gateway hides all others.
- **Go dependencies:** the standard library plus `pgx`. No web framework and no provider SDKs, because passthrough needs the raw bytes.

### 3.1 Request path

1. Look up the token by its sha256 hash, from memory.
2. Resolve the model to a connection.
3. Check endpoint, model and provider access.
4. Check the rate limit in Postgres, only if one is set.
5. Replay the response cache on an exact match.
6. Check budgets and reserve an estimate.
7. Call the provider and stream the answer while reading usage.
8. Queue the log row and settle the reservation.

### 3.2 Performance

- **Configuration cache:** in memory, refreshed by Postgres `LISTEN/NOTIFY`, with a 30-second expiry as fallback. A revoked token therefore stops working after at most 30 seconds, normally at once.
- **Spend counters:** `spend_counter` replaces today's sums over `audit_log` on each budgeted request.
- **Batched writes:** log rows and counters are written together in one transaction, every 250 ms or 500 rows.
- **Several replicas:** each replica sees the others' spend after a flush, so a budget can overshoot by what is in flight. That is documented, not hidden.
- **Database down:** the queue is bounded. When it is full, budgeted requests get `503`. Requests without a budget continue, and lost log rows are counted in a metric.
- **Shutdown:** fail the health check but keep serving for 5 seconds, so that a load balancer stops sending traffic first. Then stop accepting, drain streams for up to 120 seconds, flush the queue.

Go helps with many concurrent streams. A single request gets barely faster, because nearly all of its time is spent at the provider. Measured on an Apple Silicon laptop with `gateway/cmd/loadtest` against a fake provider. Other work ran during the TypeScript measurement, so the factors are rough:

| Load                                   | TypeScript (v0.32) | Go           |
| -------------------------------------- | ------------------ | ------------ |
| 100 streams, median time to first byte | 91 ms              | 4.4 ms       |
| 500 streams, median time to first byte | 415 ms             | 8.8 ms       |
| 100 clients without streaming          | 1,078 req/s        | 49,935 req/s |
| Memory after 500 streams               | 492 MB             | 124 MB       |

At the highest rate the request log could not keep up, and about 4% of the budgeted requests were refused with `503`, as 3.2 demands.

## 4. Data model

| Table                 | Purpose                                                                                              |
| --------------------- | ---------------------------------------------------------------------------------------------------- |
| `team`                | name, slug, limits                                                                                   |
| `project`             | `team_id`, name, slug, limits. Replaces `service`                                                    |
| `token`               | `project_id`, name, hash, display prefix, `environment` label, endpoints, limits, expiry, revoked at |
| `provider_connection` | slug, provider, base URL, encrypted key, priority. Replaces `provider_secret`                        |
| `model_alias`         | name and ordered targets (phase 5)                                                                   |
| `role`                | name and a list of permissions; built-in roles are read-only                                         |
| `role_binding`        | user, role, and exactly one scope: organization, team or project                                     |
| `request_log`         | one row per gateway request, with team, project and token ids                                        |
| `audit_log`           | admin actions only: who changed what                                                                 |
| `provider_file`       | which project uploaded a file to a provider account                                                  |
| `spend_counter`       | scope, window start and USD spent                                                                    |

`model_price` gains `max_output_tokens`, which 2.6 needs. Kept as they are: `response_cache`, `settings`, and the better-auth tables. Policies are removed. Limits are set where they apply.

### 4.1 Limits

Each level (organization, team, project, token) can set the same fields:

- **Allowed models and connections:** a request must pass every list that is set.
- **Daily and monthly budget:** each level is its own pool, and a request must fit all of them.
- **Requests per minute:** applies per token. The strictest value wins.
- **Cache lifetime:** the nearest value wins.

A lower level can only narrow what it inherits.

A budget only holds if every request can be priced. So when any budget applies to a request:

- **A model without a price is refused** with `402`. An administrator can set a price, also 0. Ollama connections are exempt, because they are self-hosted.
- **Realtime client secrets are refused**, because the session runs directly between the client and the provider.
- **Fields that select a rate the price table cannot express** (a priority or fast tier) are refused.
- **Anthropic's `fallbacks: "default"` is accepted**, although Anthropic picks the model. It runs only after a refusal, and the answer names it, so it is charged at its own price. Where a level restricts the models, the request is a `400`, because the choice cannot be checked beforehand.
- **A stream the client leaves early** is charged for what was delivered, marked as estimated.

Budgets are checked against recorded and reserved spend. One request may still end above the limit, because its real cost is known only afterwards.

### 4.2 Simple by default

- First start creates one team and one project, both named "Default".
- While only one team exists, the console shows no team anywhere, except for the button "Add team" on Projects. Projects are hidden the same way.
- "New token" needs a name and nothing else. Limits sit behind "Advanced".
- The second project or team makes that level visible. No mode switch and no migration.

### 4.3 Import from 0.32

v1 cannot migrate a 0.x database. With `IMPORT_POSTGRES_DB` set, the first console start on an empty v1 database reads a 0.32 database on the same server and copies its configuration in one transaction, then the request log in a second one. The old database is only read. Both installations need the same `ENCRYPTION_KEY`.

- **Copied:** users with their passwords and SSO links, pending invitations, provider keys, services, tokens, own prices, settings, and the spend of the current day and month. Tokens and provider keys keep working.
- **Request log:** every request that belongs to a service, with its original cost and time. Its route reads `0.32 chat`, because 0.32 did not store the route. Deleted services and revoked tokens come along as deleted projects and revoked tokens, so that the log can name them. Budgets do not count the log again.
- **Left behind:** sessions, the response cache, the old audit entries of the console and requests without a valid token.
- **Names:** a service becomes a project in the team "Default". Owners and admins keep their role. Members become developers if members could manage tokens or services, otherwise viewers.
- **Limits:** presets are merged into the project or token that used them. An empty list allowed everything and becomes "not set"; `0` meant unlimited and becomes "not set".
- **Rate limits:** a token could go above its service. Then the project sets no rate and each of its tokens carries its own.
- **Providers:** allowed providers become the connections that exist at that moment. A pinned key excludes the other connections of the same provider. The old order of choice becomes the connections' priority.
- **What v1 cannot express** is written to the log and the audit log, by project.

The configuration is never imported into an installation that is in use. The request log follows once, also later: an installation that 1.0.0-rc.1 imported without it catches up on the next start with the variable set. After that the variable has no effect.

### 4.4 Request log retention

The request log is kept forever unless `settings.write` sets a number of days (1 to 3650). The console then deletes older rows once an hour, in small batches. Usage figures come from the same rows, so they disappear as well. Budgets do not, because they count in `spend_counter`. A request without a price stays until its month is over, so that a price added later still reaches the budget. There is no default period: an update never deletes data by itself.

## 5. Permissions

A user holds roles through bindings. A binding applies to its scope and everything below it. Rights only add up; there are no deny rules.

| Permission            | Owner | Admin | Developer | Viewer |
| --------------------- | ----- | ----- | --------- | ------ |
| `usage.read`          | yes   | yes   | yes       | yes    |
| `requests.read`       | yes   | yes   | yes       | yes    |
| `tokens.read`         | yes   | yes   | yes       | yes    |
| `tokens.write.own`    | yes   | yes   | yes       | no     |
| `tokens.write.any`    | yes   | yes   | no        | no     |
| `projects.write`      | yes   | yes   | no        | no     |
| `limits.write`        | yes   | yes   | no        | no     |
| `members.write`       | yes   | yes   | no        | no     |
| `connections.write` ¹ | yes   | yes   | no        | no     |
| `prices.write` ¹      | yes   | yes   | no        | no     |
| `teams.write` ¹       | yes   | yes   | no        | no     |
| `settings.write` ¹    | yes   | no    | no        | no     |

¹ Only effective in an organization-wide binding.

- One function, `can(user, permission, scope)`, decides everywhere in the console.
- Nobody can grant a permission they do not hold themselves, and the last owner cannot be removed.
- Custom roles only need a form later, because roles are already data.

### 5.1 Passwords

- **Change:** everyone changes their own password under Account, with the current one. Their other sessions end.
- **Link from an admin:** whoever holds `members.write` on the organization and every permission the member holds can create a password link. So an admin cannot take over an owner. If the creator loses these rights, or the member gains more, the link stops working.
- **Link by email:** with SMTP configured, the login page sends a link on request. The answer does not reveal whether the account exists.
- **A link** works once, for one hour, and ends all sessions of the account. Only its hash is stored.
- **SSO:** an account without a password does not get one this way.

### 5.2 Language

- **Console:** English, German, French, Spanish, Italian and Dutch. The browser's language decides on the first visit, and people pick another one in the account menu or on the sign-in page. The language is kept in a cookie, so it belongs to the browser and not to the account.
- **English everywhere:** the gateway's API errors, emails, server logs, the CSV export, and what the audit log stores.
- **Figures** keep the English format in every language, because they stand next to USD amounts. Dates follow the language.
- **Texts** live in `messages/{locale}/`. Paraglide compiles them into typed functions. English is the source, and a text without a translation falls back to it.

## 6. Phases

Phases 1 and 5 leave the whole product usable. Phase 2 changes the schema under the old console, so on this branch the console is broken until phase 4. Nothing is released in between.

1. **Baseline and skeleton.** Load test with a fake provider against today's gateway. Go service with token lookup, passthrough of all three formats, usage and logging. _Done when_ the OpenAI and Anthropic SDKs stream through it and the before/after numbers are in this file.
2. **Schema and limits.** New tables, spend counters, rate limits, cache and the effective-limits endpoint. _Done when_ a request over budget is refused at each of the four levels.
3. **Translation.** Canonical form, plus encoders and decoders for Responses, Messages, Chat and Gemini. _Done when_ the test matrix passes: 3 formats × 4 provider families × text, streaming, tools and reasoning.
4. **Console.** Teams, projects, tokens and roles on the new schema, the simple mode, and Connect snippets that lead with Responses. The TypeScript gateway and `/api` are deleted. _Done when_ a new install gets from setup to its first request without seeing the word "team".
5. **Aliases and fallbacks.** Aliases with ordered targets. The next target is tried only before the first byte reaches the client. _Done when_ a request survives one failing provider.

## 7. Not in v1

- Separating stored responses by project: whoever knows a `previous_response_id` and may use the connection can continue that response
- Admin REST API, Terraform provider, SCIM
- Storing prompts and responses, or emulating `previous_response_id`
- Hosted tools for providers that lack them
- Load balancing across keys, semantic cache, guardrails
- Redis
