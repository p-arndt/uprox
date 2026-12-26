# Gateway API

The public API of the Go gateway. The base URL is your uprox origin: `https://uprox.example.com/v1`, or `/v1beta` for Gemini's format.

## Authentication

Send a uprox token (`uprox_live_…`) in one of these headers, checked in this order:

- `Authorization: Bearer <token>`
- `x-api-key: <token>`
- `x-goog-api-key: <token>`

A token in the query string is ignored. A revoked or changed token takes effect at once, and after about 30 seconds at the latest while the database is reachable.

## Routes

| Route                                                   | Endpoint permission    | Providers             |
| ------------------------------------------------------- | ---------------------- | --------------------- |
| `POST /v1/responses`                                    | generate               | all                   |
| `POST /v1/messages`                                     | generate               | all                   |
| `POST /v1/chat/completions`                             | generate               | all                   |
| `POST /v1/messages/count_tokens`                        | generate               | Anthropic             |
| `GET /v1/models`, `GET /v1/model/info`                  | models                 | all                   |
| `POST /v1/embeddings`                                   | embeddings             | all but Anthropic     |
| `POST /v1/images/generations`, `POST /v1/images/edits`  | images                 | OpenAI, Azure, custom |
| `POST /v1/audio/transcriptions`                         | audio                  | OpenAI, Azure, custom |
| `POST /v1/realtime/client_secrets`                      | realtime               | OpenAI, Azure, custom |
| `GET`, `POST /v1/files`; `GET`, `DELETE /v1/files/{id}` | files                  | OpenAI                |
| `GET /v1/files/{id}/content`                            | files                  | OpenAI                |
| `GET /v1beta/models`, `GET /v1beta/models/{model}`      | models                 | Gemini                |
| `POST /v1beta/models/{model}:{method}`                  | generate or embeddings | Gemini                |
| `GET /healthz` (gateway port only)                      | no token               | none                  |

A token without an endpoint restriction may use all of them. A custom or Ollama endpoint must actually implement what you call.

- **`/v1/models`** answers in the OpenAI shape, or in the Anthropic shape when the request has an `anthropic-version` header. It lists aliases, each bare model name once, and also `slug/model` for models that several connections serve.
- **`/v1/model/info`** returns prices per token in LiteLLM's `/model/info` shape. Long-context prices are not included.
- **`count_tokens`** is free. For a model that no Anthropic connection serves it answers `400`.
- **`/v1beta`** forwards Gemini's format unchanged. Methods: `generateContent`, `streamGenerateContent`, `countTokens`, `embedContent`, `batchEmbedContents`.
- **Embeddings for Gemini** are translated. Input must be a string or an array of strings.
- **Images edits and transcription** take `multipart/form-data`. Send the `model` field before large files.
- **Realtime** needs `session.model` (or the transcription model). The session then runs directly against the provider: **it is not logged in detail, and where a budget applies the request is refused with `402`.**
- **Files** belong to the project that uploaded them. Other projects get `404`, and a text request that names another project's `file_id` on an OpenAI connection gets `400`. Files created outside uprox are not visible. Uploads and downloads use the OpenAI connection with the highest priority that the token may use.

## Model names

| Form                   | Meaning                                                                   |
| ---------------------- | ------------------------------------------------------------------------- |
| `smart`                | An alias; checked first. Its targets are tried in order.                  |
| `azure-eu/gpt-6.2-sol` | Connection slug and model. The model does not have to be listed.          |
| `gpt-6.2-sol`          | The connection with the highest priority that serves it, the oldest wins. |

A connection serves a model if it lists it, or if the name has one of its provider's prefixes: `gpt-`, `o1`, `o3`, `o4`, `chatgpt`, `text-embedding-`, `dall-e`, `whisper` (OpenAI, Azure), `claude-` (Anthropic), `gemini-`, `gemma-` (Gemini). Names that nothing claims can go to Azure connections, and to Ollama or custom connections whose model list could not be read.

Alias fallback happens when the provider cannot be reached or answers 408, 429 or 5xx, and only before the first byte reaches the client.

## Passthrough and translation

| Connection     | Speaks natively                                |
| -------------- | ---------------------------------------------- |
| OpenAI, Azure  | Responses, Chat Completions                    |
| Anthropic      | Messages                                       |
| Gemini         | Gemini (`/v1beta`)                             |
| Ollama, custom | Chat Completions; Responses if marked that way |

If the connection speaks the client's format, uprox forwards the body with the model name rewritten. Streaming Chat requests also get `stream_options.include_usage`; the extra usage chunk is removed if you did not ask for it. New provider fields work without a uprox update. Only these client headers are forwarded: `anthropic-version` and `anthropic-beta` to Anthropic, `openai-beta` to OpenAI and Azure.

One exception: from GPT-5.4 on, OpenAI refuses function tools in Chat Completions while the model reasons, which GPT-5.6 and later do by default. uprox translates such a request to the Responses API, so the limits below apply to it. Azure deployments are recognised only if their name starts with the model name, such as `gpt-6.2-sol`.

Otherwise the request is translated through a common form. A request that carries reasoning from another provider is also rebuilt this way when possible, so that the foreign blocks can be left out.

## What cannot be translated

A field that changes the result and has no equivalent is a `400` that names the field. A hint is dropped and named in `x-uprox-dropped-params`. These rules apply only to translated requests, except where noted.

**Rejected with `400`**

- Hosted and server tools (web search, code interpreter, computer use), MCP servers. Function tools work everywhere. Custom tools and tool namespaces work in the Responses API, but not custom tools in Chat Completions.
- `previous_response_id`, `conversation`, `prompt`, `store: true`. Send the full history.
- `background: true` (on passthrough too).
- Uploaded files referenced by `file_id`.
- `n` other than 1, `logprobs`, `top_logprobs`, `frequency_penalty`, `presence_penalty`, `logit_bias`, non-text `modalities`, automatic `truncation`, a `verbosity` other than `medium`.
- The deprecated Chat fields `functions` and `function_call`.
- Any other field the translator does not know.

**Rejected by particular targets**

| Target           | Not accepted                                                                                                          |
| ---------------- | --------------------------------------------------------------------------------------------------------------------- |
| Anthropic        | some `temperature` and `top_p` values; forced `tool_choice` on some models; files other than PDF or text              |
| Gemini           | `parallel_tool_calls: false`; more than 5 stop sequences; a seed outside 32 bits; non-text tool results on 2.x models |
| OpenAI Responses | stop sequences, `seed`                                                                                                |
| Chat endpoints   | files given only by URL; media in assistant messages                                                                  |

**Dropped and reported**

`metadata`, `user`, `service_tier`, `safety_identifier`, the prompt cache fields, `cache_control`, Anthropic's `context_management`, `store: false`, a seed sent to Anthropic, and reasoning settings or tool error flags that the target cannot carry. The list is not exhaustive; read the header.

**Mapped**

- Reasoning effort and thinking budgets are converted to what the target model accepts.
- Reasoning comes back with its signature or encrypted content. Return it unchanged in the next turn, so that tool loops keep working. It only counts at the provider that made it.
- A custom tool of the Responses API becomes a function with one string parameter; its grammar moves into the description and is not enforced. Calls come back as custom tool calls. In a stream, the input arrives in one piece when the call is complete.
- A tool namespace is flattened to `namespace__tool` for the model. Calls come back with their namespace.
- JSON mode without a schema becomes an instruction to Anthropic models, and a Markdown code fence around the answer is removed. Unlike at OpenAI, valid JSON is very likely but not guaranteed. Send a schema if you need a guarantee.
- Anthropic requires an output limit. If you give none, uprox sends the model's maximum from the price table, or 8192.

## Errors

Errors use the format of the route: Anthropic for `/v1/messages`, Gemini for `/v1beta`, OpenAI otherwise.

| Status | Meaning                                                                         |
| ------ | ------------------------------------------------------------------------------- |
| `400`  | Invalid body (including a repeated key), or a field the target cannot serve     |
| `401`  | Missing, unknown, expired or revoked token                                      |
| `402`  | A budget is used up; the message names the level                                |
| `403`  | The token may not use this model, connection or endpoint                        |
| `404`  | Unknown model, route or file                                                    |
| `413`  | Body too large (64 MiB by default; file uploads at least 512 MiB)               |
| `429`  | Rate limit, with `Retry-After`                                                  |
| `500`  | Internal gateway error                                                          |
| `502`  | The provider is unreachable, misconfigured or rejected the gateway's key        |
| `503`  | The gateway is starting, or cannot check or record spend for a budgeted request |

Other provider errors keep the provider's status. On passthrough the provider's error body is returned unchanged. A failure after a stream has started arrives as an error event in the stream. Compressed request bodies are not accepted.

## Response headers

| Header                                                  | Meaning                                                                         |
| ------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `x-uprox-request-id`                                    | On every response; the id in the request log. An id you send is ignored.        |
| `x-uprox-dropped-params`                                | A field left out by translation. One header line per field.                     |
| `x-uprox-cache`                                         | `HIT` or `MISS`, only on requests that can be cached                            |
| `retry-after`, `x-ratelimit-*`, `anthropic-ratelimit-*` | Passed on from the provider, as are `request-id`, `x-request-id` and Azure's id |

## Cost

Requests are priced from the token usage the provider reports. Where a budget applies, **a model without a price is refused** with `402`, except on Ollama connections, and so are realtime client secrets. OpenAI's `image_generation` tool must name its `model` there, or the request is a `400`: the answer does not say which image model ran. If a client disconnects from a budgeted text request before usage is known, the estimate is charged.
