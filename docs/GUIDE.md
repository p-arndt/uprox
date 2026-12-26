# Guide

How uprox picks a provider, what limits do and who may do what. [API.md](API.md) lists every route.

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

When the provider speaks the client's format, the request is forwarded with only the model name rewritten (streaming Chat requests also get `stream_options.include_usage`). Otherwise uprox translates it, and refuses what it cannot translate instead of dropping it silently. Embeddings, images, transcription, files and realtime client secrets are also available. See [docs/API.md](API.md) and [`examples/`](../examples).

### Codex with models of other makers

Codex always offers OpenAI's own web search, which no other provider can run. Switch it off in `~/.codex/config.toml`:

```toml
model = "claude-opus-5-6"
model_provider = "uprox"
web_search = "disabled"

[model_providers.uprox]
name = "uprox"
base_url = "https://uprox.example.com/v1"
wire_api = "responses"
env_key = "UPROX_TOKEN"
```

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

- **A model without a price is refused** with `402` where a budget applies. Add a price in the console, also `0`. Ollama connections are exempt.
- **Realtime client secrets are refused** where a budget applies. The session runs between the client and the provider, so uprox never sees its usage.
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

### Forgotten passwords

With SMTP configured, "Forgot your password?" on the login page sends a link. Without it, an owner or admin opens the person under **Members**, chooses **Create password link…** and passes the link on. It works once, for one hour. An admin cannot create one for an owner.

If the only owner is locked out, set the `SMTP_*` variables, restart the console and use the login page. Signed in, everyone changes their password under **Account** in the menu at the bottom left.

## Request log retention

Requests are kept until you set a period under **Settings > Request log**. The console then deletes older ones every hour. **They also disappear from Usage, with their costs.** Budgets are not affected.
