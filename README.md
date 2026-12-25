<div align="center">

<picture>
<source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
<img src="docs/logo-light.svg" alt="uprox" width="240">
</picture>

<h3>One gateway for all your LLM providers.</h3>

Every app gets its own token. You keep the provider keys, the limits and the bill.

[![CI](https://img.shields.io/github/actions/workflow/status/p-arndt/uprox/ci.yaml?branch=main&style=flat-square&label=CI)](https://github.com/p-arndt/uprox/actions/workflows/ci.yaml)
[![Release](https://img.shields.io/github/v/tag/p-arndt/uprox?label=release&sort=semver&style=flat-square&color=0065cc)](https://github.com/p-arndt/uprox/releases)
[![Gateway: Go](https://img.shields.io/badge/gateway-Go-00ADD8?logo=go&logoColor=white&style=flat-square)](gateway)
[![Console: SvelteKit](https://img.shields.io/badge/console-SvelteKit-FF3E00?logo=svelte&logoColor=white&style=flat-square)](src)

[What is it?](#what-is-uprox) · [Quick start](#quick-start) · [Guide](docs/GUIDE.md) · [API](docs/API.md) · [Deployment](docs/DEPLOYMENT.md) · [Upgrade from 0.x](docs/DEPLOYMENT.md#upgrading-to-v1)

<br>

<picture>
<source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/overview-dark.png">
<img src="docs/screenshots/overview-light.png" alt="Overview: spend, requests and a chart per model">
</picture>

</div>

<br>

## What is uprox?

As soon as a few apps use LLMs, the provider keys end up everywhere: in `.env` files, in CI, on laptops. Nobody knows which app caused the bill, and a leaked key means replacing it in every place.

uprox is a server you run yourself, between your apps and the providers. The real keys live only there. Each app gets a **uprox token**, and you decide what that token may use and how much it may spend.

```mermaid
flowchart LR
    apps([Your apps]) -->|uprox token| gateway[<b>Gateway</b><br>Go]
    gateway -->|provider key| providers([OpenAI<br>Anthropic<br>Gemini<br>and more])
    you([You]) --> console[<b>Console</b><br>SvelteKit]
    console --- db[(Postgres)]
    gateway --- db
```

For every request, the **gateway** does four things:

1. It checks the token and what it may use.
2. It picks the provider for the model and checks that the budget has room left.
3. It sends the request with the real key, and translates it if the provider speaks another API.
4. It logs tokens, cost and duration. Prompts and answers are not part of the log.

In the **console** you add providers, create tokens, set limits and see where the money goes.

For your code, that is one changed line:

```diff
- client = OpenAI(api_key="sk-…")
+ client = OpenAI(api_key="uprox_live_…", base_url="https://uprox.example.com/v1")

  client.responses.create(model="claude-opus-5-6", input="Hello")
  client.responses.create(model="gpt-6.2-sol", input="Hello")
```

## Features

- **All providers in one place.** OpenAI, Anthropic, Google Gemini, Azure OpenAI, Ollama and any OpenAI-compatible endpoint, also several accounts or regions of the same one.
- **Budgets and rate limits.** Per day and per month, for everyone, a team, a project or a single token. If you like, an email warns you before a budget runs out.
- **Fallbacks.** If a provider is down or overloaded, the next model in your list answers.
- **Cost analysis.** Spend, tokens, speed and errors by model, project, team and token. Model prices update daily.
- **Teams and roles.** Owner, admin, developer and viewer, bound to the organization, a team or a project. Sign-in with SSO (OIDC) or a password.
- **Safe storage.** Provider keys are encrypted with AES-256-GCM, and every change in the console lands in an audit log.
- **Ready for production.** Run several replicas and update them one by one while streams keep running.

<table>
<tr>
<td width="50%"><picture>
<source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/usage-dark.png">
<img src="docs/screenshots/usage-light.png" alt="Usage by model">
</picture></td>
<td width="50%"><picture>
<source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/requests-dark.png">
<img src="docs/screenshots/requests-light.png" alt="Request log">
</picture></td>
</tr>
<tr>
<td align="center"><b>See what every model costs</b></td>
<td align="center"><b>Follow every request</b></td>
</tr>
</table>

## How it fits together

### Projects and limits

Tokens belong to a project, and projects belong to a team. Each level can have its own budget, rate limit and list of allowed models, and **a lower level can only narrow what it inherits**:

| Level        | Example                | Limit                          |
| ------------ | ---------------------- | ------------------------------ |
| Organization | your company           | $2,500 a month                 |
| Team         | Customer care          | only Claude and GPT models     |
| Project      | Support assistant      | $400 a month                   |
| Token        | `support-assistant-ci` | $5 a day, 30 requests a minute |

Once a budget is used up, further requests get a `402` that names the level. If you do not need teams, ignore them: uprox starts with one project and hides the rest.

<picture>
<source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/projects-dark.png">
<img src="docs/screenshots/projects-light.png" alt="Projects with their tokens, spend and budgets">
</picture>

### One API for every model

Use the API your tool already speaks. Each of them reaches every text model:

| Route                       | Made for                                      |
| --------------------------- | --------------------------------------------- |
| `POST /v1/responses`        | OpenAI SDK, agents, new code                  |
| `POST /v1/messages`         | Claude Code, Anthropic SDK                    |
| `POST /v1/chat/completions` | Everything that speaks the classic OpenAI API |
| `/v1beta/…`                 | Google's GenAI SDK (Gemini models only)       |

Embeddings, images, transcription, files and realtime work too, where the provider offers them. If a setting would change the result and cannot be translated, you get a clear error instead of a different answer.

### Model names

| You write              | You get                                                            |
| ---------------------- | ------------------------------------------------------------------ |
| `gpt-6.2-sol`          | The model, from the connection with the highest priority           |
| `azure-eu/gpt-6.2-sol` | The model from exactly this connection                             |
| `smart`                | An alias you define, such as "Claude Opus first, then GPT-6.2 Sol" |

With an alias you can switch models in the console, without touching the apps.

## Quick start

You need Docker with Compose. In an empty folder, run:

```sh
curl -fsSLo compose.yaml https://raw.githubusercontent.com/p-arndt/uprox/main/compose.quickstart.yaml
cat > .env <<EOF
UPROX_VERSION=1.0.0-rc.3
POSTGRES_PASSWORD=$(openssl rand -hex 24)
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
ENCRYPTION_KEY=$(openssl rand -base64 32)
INTERNAL_SECRET=$(openssl rand -hex 32)
EOF
docker compose up -d
```

This downloads [`compose.quickstart.yaml`](compose.quickstart.yaml), creates random secrets and starts the console, the gateway and Postgres. `UPROX_VERSION` pins the release candidate, because `latest` is still 0.32 and has no separate gateway. Then:

1. Open <http://localhost:3000/setup> and create your account.
2. Under **Connections**, connect a provider with its API key.
3. Under **Tokens**, create a token and copy it.
4. Send your first request:

```sh
curl http://localhost:8080/v1/responses \
  -H "Authorization: Bearer uprox_live_…" \
  -H "Content-Type: application/json" \
  -d '{ "model": "claude-opus-5-6", "input": "Hello" }'
```

It shows up under **Requests** a moment later, with its cost.

> [!IMPORTANT]
> Back up `ENCRYPTION_KEY` from the `.env` file. Without it, the stored provider keys are lost.

### On a server

[`compose.prod.yaml`](compose.prod.yaml) runs the same stack behind Traefik with TLS, on one domain for console and gateway. The [deployment guide](docs/DEPLOYMENT.md) covers the setup, other reverse proxies, several replicas and the [upgrade from 0.x](docs/DEPLOYMENT.md#upgrading-to-v1).

## Connect your tools

<details>
<summary><b>Claude Code</b></summary>

```sh
export ANTHROPIC_BASE_URL=http://localhost:8080
export ANTHROPIC_AUTH_TOKEN=uprox_live_…
claude
```

</details>

<details>
<summary><b>OpenAI SDK</b></summary>

```ts
import OpenAI from 'openai';

const client = new OpenAI({ baseURL: 'http://localhost:8080/v1', apiKey: 'uprox_live_…' });
const response = await client.responses.create({ model: 'claude-opus-5-6', input: 'Hello' });
```

</details>

## Documentation

| Page                                                                     | What you find there                            |
| ------------------------------------------------------------------------ | ---------------------------------------------- |
| [Guide](docs/GUIDE.md)                                                   | Models, aliases, limits, budgets and roles     |
| [API](docs/API.md)                                                       | Every route, header and error                  |
| [Deployment](docs/DEPLOYMENT.md)                                         | Traefik, replicas and upgrades                 |
| [Configuration](docs/CONFIGURATION.md)                                   | All environment variables                      |
| [Security](docs/SECURITY.md)                                             | What is stored, and how                        |
| [Development](docs/DEVELOPMENT.md), [Architecture](docs/ARCHITECTURE.md) | Running from source, and how the code is built |

## License

[MIT](LICENSE)
