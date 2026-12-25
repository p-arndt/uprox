# Security

**Encrypted or hashed**

- Provider keys are stored with AES-256-GCM. Both services need the same `ENCRYPTION_KEY`.
- Links for a new password are stored as SHA-256 hashes, work once and expire after an hour.
- Tokens are stored as SHA-256 hashes. A token created as re-copyable also has an AES-256-GCM copy.

**Stored in plain form**

- The response cache, when enabled, holds model answers in Postgres until they expire.
- The request log holds, per request: time, route, team, project, token, environment, provider, connection, model, status, token counts, cost, latency, client IP and a short note such as why it was refused. It holds no prompts and no completions. Rows stay until they are older than the period under Settings > Request log; without one they are kept forever.
- Service logs hold request ids, routes, statuses, sizes, durations and IP addresses, no bodies and no credentials.

**Network**

- The internal API (port 8081) requires `INTERNAL_SECRET` and must never be public. It listens on `127.0.0.1` unless `INTERNAL_ADDR` says otherwise.
- `X-Forwarded-For` is believed only from the CIDRs in `TRUSTED_PROXIES`.
- `BLOCK_PRIVATE_UPSTREAMS=true` refuses providers on private and loopback addresses. It is off by default so that a local Ollama works. Link-local and cloud metadata addresses are always refused.

**Data at the provider**

- uprox forwards your requests as they are on passthrough. OpenAI stores Responses unless the request says `store: false`.
- Files uploaded through uprox belong to the uploading project; other projects cannot list, read or reference them. Stored responses are not separated this way: a token that knows a response id and may use the connection can continue it.
