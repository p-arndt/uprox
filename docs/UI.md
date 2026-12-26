# Console UI blueprint

Flows, layout, fields and copy of the v1 console. `SPEC.md` decides behaviour, this file decides pages. Visual styling is not covered. Quoted text is final copy; `{…}` is a value.

## 1. Rules for every page

### 1.1 Shell

- **Navigation:** groups separated by space, without headings. Overview, Requests, Usage — Projects, Tokens — Models, Connections — Teams, Members, Settings.
- **Below the navigation:** account menu, opened by the mark and name of the person: "Account" with the email, "Theme" as three icons (Light, Dark, Same as system), "Language" with the current one, "Sign out".
- **Jump to (⌘K / Ctrl K):** the visible pages, plus the actions the user may take: "New token", "New project", "Connect a provider", "Invite member". No entity search. **Skip link:** "Skip to content", first in the tab order. **Page title:** "{Page} · uprox"; on detail pages "{name} · {Page} · uprox".
- **Mobile (below 768px):** the navigation is a sheet behind a "Menu" button. The primary action stays in the page header.
- **Shown when:** Overview, Usage: `canAnywhere('usage.read')`. Requests: `canAnywhere('requests.read')`. Projects, Tokens: `canAnywhere('tokens.read')`. Models: any role. Connections: `can('connections.write')`. Teams: `showTeams`. Members: `canAnywhere('members.write')`. Settings: `canAnywhere('limits.write')` or `can('settings.write')`.

### 1.2 One team, one project

`hierarchy()` runs once in `/app/+layout.server.ts`. Pages read `data.showTeams` and `data.showProjects`.

- **showTeams false:** no team column, filter, usage dimension, role scope or limit source. Audit entries about teams are left out of the target filter. A limit left on the hidden level (set before the other teams were deleted) still applies, so it is shown as "Group {name}" and links to `/app/teams/[id]`.
- **showProjects false:** no project column, filter, usage dimension, role scope or picker. The Projects page stays in the navigation. It is where a second project comes from.
- **The first extra team:** Projects has the secondary button "Add team" (`teams.write`). See 6.3. It is the only mention of teams until a second one exists.

### 1.3 Permissions in the page

- Use `can(data.bindings, permission, scope)` with the real scope of the row, not the organization. The server function checks again.
- A control the user may not use is absent. A value they may read stays as text.
- A page opened by URL without the right shows the no-permission state inside the shell, with status 403: "You don't have access to this page" / "Ask an owner or admin for the {permission in words} permission." / link "Go to overview".
- An entity that is missing or not visible is always a 404, so ids cannot be probed: "Not found" / "It may have been deleted, or you don't have access to it." / link "Back to {list}".

### 1.4 States

| State               | Behaviour                                                                                                                                                                                    |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Loading             | Navigation keeps the old page with a progress line. Streamed panels reserve their final height with skeleton rows. No spinner in place of a page                                             |
| Refreshing          | Old rows stay, slightly dimmed, `aria-busy`. Never blank a table that has data                                                                                                               |
| Empty, no data yet  | One sentence that says what appears here, plus the action that fills it. No action if the user may not take it                                                                               |
| Empty, filtered     | "Nothing matches these filters." and "Clear filters"                                                                                                                                         |
| Page error          | "This page could not be loaded" / "Try again. If it keeps failing, check the console log for {error id}." / button "Try again"                                                               |
| Panel error         | "Could not load {panel}." and "Try again", in the panel. The rest of the page works                                                                                                          |
| Gateway unavailable | Only parts that need the gateway change. Text: "The gateway is not answering, so {what} can't be shown." The `reason` of `GatewayResult` follows for `connections.write`. Button "Try again" |

Saving, revoking and creating never need the gateway. They stay enabled while it is down.

### 1.5 Tables, filters, forms

- **Filters** live in the URL and are applied by the server where the list is paged. Changing one replaces the history entry and keeps focus. Active filters are visible without opening anything. "Clear filters" appears once one is set.
- **Rows:** the name is the link; the row is not one large button. Row actions sit in one menu, "Actions for {name}". **Sorting:** header buttons with `aria-sort`. Text sorts ascending first, numbers and dates descending. URL: `sort=lastUsed&dir=desc`.
- **Numbers** are right-aligned. Missing is "—" with a screen reader text, zero is "0". Costs of single requests have four decimals, other money two; less than that is "<$0.01". **Time:** relative in tables ("4 min ago"), exact in a tooltip and in the detail view. Budgets and usage windows are UTC and say so.
- **Mobile tables:** below 640px each row becomes a two-line list item: name and main value, then status and time. Nothing scrolls sideways except code.
- **Forms:** labels above fields, optional fields say "(optional)". Validate on blur and on submit. `InputError.field` puts the message under its field, moves focus to the first one, and opens a collapsed "Advanced" that holds it. Input stays after an error, except passwords. The submit button shows progress ("Creating…") and blocks a second submit.
- **Unsaved changes** in an inline form: leaving asks "Discard unsaved changes?" with "Discard" and "Keep editing". **Dialogs:** at most one at a time; full-screen sheet on mobile. Focus returns to the trigger.
- **Destructive actions** use an alert dialog that names the object and the consequence. The button repeats the verb: "Revoke token", never "OK". Focus starts on "Cancel".
- **Toasts** confirm only what is not visible on the page. Errors never appear only in a toast. **Copy buttons** change to "Copied" for 2 seconds and announce it. If the clipboard is blocked, select the text and show "Press {⌘C} to copy".
- **Words:** "token", not machine token, API key or credential. "Connection", not provider key. "Refused" when uprox said no, "failed" when the call broke. "No limit set", not unlimited. "Whole organization", not global, instance or workspace.

## 2. Entry pages

They share one sheet in the middle of the page: product name, title, form. No marketing text. Around it run the routes from projects to providers, see "Entry pages" in [DESIGN.md](DESIGN.md).

**Setup — `/setup`.** Primary action: "Create owner account". Question: who owns this installation? Reachable only until an owner exists, then it redirects to `/login`.

- **Title** "Set up uprox". **Text** "This account becomes the owner. You can invite others later."
- **Fields:** Name, Email, Password (hint "At least 8 characters", with "Show password"). No confirmation field; showing the password replaces it.
- **With SSO:** button "Continue with {provider}" above the form, separated by "or". Text: "The first person to sign in becomes the owner." **No sign-in method enabled:** "No sign-in method is enabled" / "Set up email sign-in or SSO in the environment, then reload this page."
- **Errors:** "Enter your name", "Enter a valid email address", "Use at least 8 characters", "The account could not be created. Try again." **Success:** go to `/app`. No toast and no tour.

**Login — `/login`.** Question: who are you? Primary action: "Sign in".

- **Title** "Sign in to uprox". **Fields:** Email, Password. SSO button first when enabled; with SSO only, no form at all.
- **Errors:** "Email or password is wrong." (never which one), "SSO sign-in failed: {reason}", "No account exists for this address. Ask an owner or admin for an invitation."
- `redirectTo` is kept, so an invite or a shared request link survives the sign-in. **Forgotten password:** with SMTP a link "Forgot your password?" to `/forgot`, otherwise the line "Forgot your password? Ask an owner or admin for a link."

**Forgotten password — `/forgot`.** Primary action: "Send link". One field, Email. The answer is the same whether or not the account exists: "If this address has an account with a password, a link is on its way. It works for one hour."

**New password — `/reset/[token]`.** Primary action: "Save password". Shows the address and one password field, then "Password saved" / "Sign in with your new password." with the button "Go to sign in". **Unusable link:** "This link can't be used" / "It has expired or was already used. Ask for a new one."

**Invitation — `/invite/[id]`.** Question: what am I joining, and as whom? Primary action: "Accept invitation" or "Create account and accept".

- **Title** "Join uprox". **Text** "{email} was invited as {role}" plus " on {scopeName}" when the scope is not the organization.
- **Signed in with the invited address:** button "Accept invitation".
- **Signed in with another address:** "This invitation is for {email}. You are signed in as {current}." Button "Sign out and continue", which returns here.
- **Signed out:** Email (read-only), Name, Password, button "Create account and accept"; SSO button when enabled; link "I already have an account" to the login with `redirectTo`.
- **Unusable link:** "This invitation can't be used" with one reason: "It has expired. Ask for a new one." / "It was already accepted." / "It was withdrawn." / "The link is incomplete or wrong." Link "Go to sign in".

**No access — any `/app` page for an account without a role.** Rendered by the app layout instead of the page, without navigation. Title "You don't have access yet". Text "You are signed in as {email}, but no role has been assigned to this account. Ask an owner or admin to add one under Members." Buttons "Check again" and "Sign out".

## 3. Overview — /app

Question: is everything working, and what does it cost? Primary action: "New token" (`tokens.write.own` or `.any`).

### 3.1 First run

Shown while no visible request exists. It replaces the whole page. Title "Send your first request". One ordered list with three steps. Only the current step is open; finished steps collapse to one line with their result.

1. **"Connect a provider":** "uprox forwards requests with your provider key." The provider list of 9.2 inline; a choice opens the connect dialog. Finished: "{label} connected, {n} models".
2. **"Create a token":** "Your app uses this token instead of the provider key." Field "Name" and button "Create token". Finished: "{name} created".
3. **"Send a request":** the token-created view (5.3) inline: secret, snippets, live line.

- **The five minutes:** setup form (name, email, password) → provider, key, "Connect" → token name, "Create token" → copy the curl snippet → the request appears in the page within about 2 seconds. No step changes the route.
- **Reload during step 3:** the secret is gone. Show the snippets with `YOUR_TOKEN` and "Lost the token? Rotate it to get a new one." with "Rotate {name}".
- **First request arrives:** step 3 shows the row (model, status, duration, cost) and "Your first request went through." with links "View request" and "Go to overview". If it was refused or failed: the reason as in 4.3, and the page keeps listening.
- **Without `connections.write` and no connection:** step 1 reads "No provider is connected yet. Ask an owner or admin." Steps 2 and 3 stay closed. **Viewer:** "No requests yet. They appear here once an app sends one." **Skip:** link "Skip to overview" (`?overview=1`) shows the normal page with empty values.

### 3.2 Normal page

1. **Header:** "Overview", the ranges 7d, 30d (default) and 90d as links (`range`), primary action.
2. **Needs attention:** only rows that apply, worst first, at most 5, then "{n} more", on one washed strip under the title. Nothing is shown when nothing applies.
   - Budget at or over 100%: "{Level} {name} has used its {daily or monthly} budget: {spent} of {limit}. Requests are refused until {reset}." Link "Change limit" (`limits.write`) or "View".
   - Budget over the alert threshold: "… has used {pct} of its {window} budget." Same link.
   - Last hour, at least 5 requests and 20% failed or refused: "{n} of {m} requests failed or were refused in the last hour." Link to Requests with `range=1h` and the more frequent of the two statuses.
   - Unpriced traffic (`prices.write`): "{n} requests have no price, so they don't count towards budgets." Link "Set prices".
   - Token expiring within 7 days that was used in the last 7: "Token {name} expires in {n} days." Link to the token.
3. **Figures:** Spend, Requests and Failed (failed or refused), each with its change against the equally long period before. They are the switch of the chart: the chosen one is large and underlined. The line above names the period, or the day and the model or project the figures are limited to. Beside them the monthly budget of the organization: "{spent} of {limit}, {left} left"; without one, or without the right to see it, the spend of the month.
4. **Bars** over time, split by model or project ("Split by"), 6-hour buckets for 7 days, else days, in UTC. Below them a legend with the share of each part. Pointing at a day shows its figures; arrow keys do the same, Escape ends it.
5. **Two lists side by side, stacked on mobile:** Models and Projects by the chosen figure, 8 rows each, the rest as "Others". With one project the second is Tokens.
6. **Latest requests:** 7 rows, link "All requests".

**Choosing:** a click on a list row or legend entry limits everything to it: figures, bars, the other list and the latest requests. Its own list stays complete, so the choice can be changed. "Showing only {name}" removes it; the name in the line above the figures links to its page. Pointing only lights up bars. Nothing on the page may move vertically by pointing or switching.

Loading: figures and latest requests stream separately.

## 4. Requests — /app/requests

Question: what happened to this request, and why? No primary action; the search field is the main control. Needs `requests.read`.

### 4.1 List

1. **Header:** "Requests", with the "Live" switch and "Refresh" on the right.
2. **Filter row:** search "Search by request ID, model, token or error" (`q`); status as a segmented control "All, OK, Refused, Failed" (`status=ok|denied|error`); range "Any time, Last hour, Last 24 hours, Last 7 days, Last 30 days" (`range`). "Add filter" lists Team, Project, Token, Connection, Environment (`team, project, token, connection, environment`) with the values of the chosen one beside them, one value each. Each set one also shows as a removable chip.
3. **Table**, newest first, not sortable because it is paged by cursor. Numbers are right-aligned:
   - Time: relative, exact in the tooltip. Status: "OK", "Refused 402", "Failed 502", as text, not colour alone.
   - Model: the requested name, then "→ {model}" on a second line when an alias or a qualified name resolved to something else.
   - Token: name, then the project on a second line when `showProjects`.
   - "Input → output" in tokens: "1,204 → 388". Cost: "$0.0042", "No price" when tokens exist but no cost, "Cached" when `savedUsd` is set. Duration: total.
   - A refused or failed row has another line across the full width with the first 160 characters of `detail`, so the reason is readable without opening anything.
4. **Footer:** "Load more". Never a total, because counting the log is expensive.

- **Live** (`live=1`): reads the first page every 3 seconds while the tab is visible. New rows are inserted only while the list is at the top and no row has focus; otherwise a button "Show {n} new requests" appears above the table. More than one page of news replaces the list. After three failures: "Live updates stopped." and "Resume".
- **Empty:** "No requests yet" / "Requests appear here a moment after a client sends them." / "Create a token" if there is none, otherwise "Show how to connect" (the newest token's page). **Note under the table:** "Calls with a missing, unknown or revoked token are not listed, because they belong to no token. Clients see a 401." It also appears when a search finds nothing.

### 4.2 Detail panel

Opens beside the list from the Time link (`request={requestId}`), as a full-screen sheet below 1024px. Up and Down move through the list while focus is on it. Escape closes and returns focus to the row. A shared link opens the panel even if the row is not on the page: load it with `listRequestPage(visibility, { q: requestId }, 1)` and compare the id exactly. If nothing is found: "This request was not found, or you don't have access to it."

1. **Title:** "{Responses request}" (`requestLabel`), exact time, status, request ID with a copy button.
2. **What happened:** only for refused and failed requests, see 4.3.
3. **Route:** Requested model, Sent as, Connection (link with `connections.write`), Endpoint, Streamed yes/no, "Format translated: yes, the provider speaks another format" when `translated`. **Caller:** Team, Project, Token (link), Environment, IP address.
4. **Usage and cost:** Input, of which cache read, of which cache write, Output, Cost. Cached answer: "Answered from the uprox cache. Saved {savedUsd}." No price: "No price is set for {model}, so this request does not count towards budgets." with "Set price" (`prices.write`).
5. **Timing:** First byte, Total. The panel ends with "uprox does not store prompts or answers.", so nobody searches for them.

### 4.3 Why it was refused or failed

The block starts with a fixed title, then `detail` word for word. Never derive a level by parsing `detail`. The level comes from the text itself and from the table "Rules that apply now", which is built from `tokenEffectiveLimits(tokenId)` and `budgetStatuses(…)`. It lists only the rules of the matching kind, one row per level with a link to that level's limits (`limits.write`).

| Status             | Title                                  | Rules shown below, and next step                                                                              |
| ------------------ | -------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| refused 402        | "A budget is used up"                  | Budgets: Level, Window, Spent, Limit, Resets. Used-up rows first. "Raise the limit or wait until {reset}."    |
| refused 403        | "This token may not make this request" | Allowed models, allowed connections and the token's endpoints, per level. "The request must pass every list." |
| refused 429        | "Too many requests per minute"         | The rate limit and its level. "The client can retry after the time in the Retry-After header."                |
| 404                | "No connection serves this model"      | Link "Models" and, with `connections.write`, "Connections"                                                    |
| 400                | "The request could not be served"      | "Change the field named above, or use a model whose provider supports it."                                    |
| failed 502         | "The provider could not be reached"    | Button "Test {connection}" (`connections.write`)                                                              |
| refused/failed 503 | "uprox could not record the spend"     | "Budgeted requests wait until the database accepts writes again."                                             |
| other failed       | "The provider answered with {code}"    | "The message above comes from {provider}." Without a connection id: "The request failed inside uprox."        |

- Caption of the table: "Rules as they are now. They may have changed since {time}." This line is required: the log stores no copy of the rules. If `detail` is empty: "No reason was recorded." The table still shows.
- Gateway unavailable: "The gateway is not answering, so the current rules can't be shown." The rest of the panel works. `not_found`: "This token is no longer active, so it has no current rules."

## 5. Tokens

### 5.1 List — /app/tokens

Question: which tokens exist, and are they in use? Primary action: "New token" (`tokens.write.own` or `.any` on any project).

- **Filters:** search over name, display prefix and project (`q`); status "Current, Expired, Revoked, All" (`status`, default Current = not revoked); Project (`project`), Environment (`environment`), "Created by me" (`mine=1`).
- **Columns:** Name (link; second line the masked prefix), Project, Environment, Last used, Expires, Created by, menu. Status appears as text beside the name only when it is not active: "Expired", "Revoked".
- **Default sort:** last used, newest first; never used at the end. Also sortable: Name, Expires, Created.
- **Expires:** "Never" or "in 12 days"; within 7 days in the warning colour with the text "soon".
- **Row menu** (only when `writable`): "Edit", "Show token" (only `recopyable`), "Rotate…", "Revoke…".
- **Bulk:** checkboxes on writable rows only. Bar: "{n} selected", "Revoke…", "Clear". Confirm: "Revoke {n} tokens?" with the names, at most 10, then "and {n} more". **Hidden rows:** when Current hides something, the footer says "{n} revoked tokens hidden" with "Show".
- **Empty:** "No tokens yet" / "Apps use a token to call uprox." / "New token". A viewer sees "Ask someone with the Developer role to create one."

### 5.2 New token — dialog, `/app/tokens?new=1` (optional `&project={id}`)

Title "New token".

1. **Name**, focused. Placeholder "e.g. support-bot". Errors: "Enter a name".
2. **Project:** only when `showProjects`. Preselected when the user can write to exactly one or `project` is given; otherwise empty with "Choose a project". The user never picks a team; options are grouped by team when `showTeams`.
3. **Advanced**, collapsed. Its closed line always states what applies: "Never expires · All endpoints · production · No limits of its own". It updates with the fields, so a collapsed section hides nothing.
   - Expires: "Never", "30 days", "90 days", "1 year", "On a date…" (default Never).
   - Endpoints: "All endpoints", "Text generation", "Embeddings", "Only selected…" with checkboxes from `ENDPOINT_INFO`. Error: `endpointSelectionError`.
   - Environment: text field with suggestions from existing tokens, default "production". Hint "A label for filtering. It sets no limits."
   - "Allow showing the token again": switch, default from settings. Hint "Stores an encrypted copy. Anyone who can edit this token can then show it."
   - Limits: the shared editor (7) for `limits.write` on the project. Others see "Limits come from {levels}." and the "In effect" table of the project.
4. Buttons "Create token" and "Cancel".

### 5.3 Token created

Replaces the form in the same dialog; on the first run it renders inline. Order from top to bottom:

1. **Title** "Token created". Not re-copyable: "Copy it now. It is not stored and can't be shown again." Re-copyable: "You can show it again from the token's page."
2. **The token**, complete, monospace, selected on focus, button "Copy token". This button has the focus.
3. **Connect:** Model picker, then tabs, then the code block with "Copy".
4. **Live line:** "Waiting for the first request…" It asks `/app/requests/entries?token={id}` every 2 seconds, pauses in a hidden tab and stops after 10 minutes with "No request yet." and "Keep waiting". Success: "First request: {model}, OK, {duration}, {cost}" and "View request". Refused or failed: title and `detail` as in 4.3, and it keeps waiting.
5. **Button** "Done". Escape and clicks outside do nothing until the token was copied or "Done" was pressed; the text under the token is then announced again. For a re-copyable token they close the dialog.

The secret lives in component state only: not in the URL, storage, logs, toasts or page data after a reload.

**Tabs, in this order.** The base address is `publicGatewayUrl(origin)`. Every tab offers curl, Python and TypeScript; the choice is remembered. "Messages" also offers "Claude Code", as its first choice.

- **"Responses":** "Recommended for new code. Works with every text model." **"Messages":** "For the Anthropic SDK and Claude Code. Works with every text model." **"Chat":** "For tools that only know Chat Completions."
- **Responses, curl:** `POST {base}/v1/responses` with `Authorization: Bearer {token}` and the body `{"model": "{model}", "input": "Say hello"}`. One statement, ready to paste. Python and TypeScript use the OpenAI SDK.
- **Claude Code,** three lines: `export ANTHROPIC_BASE_URL="{base}"`, `export ANTHROPIC_AUTH_TOKEN="{token}"`, `claude`. The address has no `/v1`, because Claude Code adds it. Below: "To keep this setting, add both variables to the env block of ~/.claude/settings.json." Picking a model adds two lines, `ANTHROPIC_MODEL` and `ANTHROPIC_DEFAULT_HAIKU_MODEL`, both with that model. If it is not a Claude model: "Claude Code is made for Claude models. Others may work with limits."
- **OpenAI SDK:** `base_url` / `baseURL` is `{base}/v1`, then `responses.create` or `chat.completions.create`. **Anthropic SDK:** the base URL is `{base}` without `/v1`, the token goes into `auth_token` / `authToken`, and `max_tokens` is 500.
- **Model picker:** aliases first, then the models of `gatewayModels()`, without embedding, image and audio models. Default: the model of the newest successful request the user can see, otherwise the first alias, otherwise the cheapest priced model of the connection with the highest priority. The Claude Code language starts without a model.
- **Gateway unavailable or no models:** the picker becomes a text field with "Enter a model name", and the code contains `MODEL_NAME`.
- **No connection exists:** above the tabs "No provider is connected yet, so requests will fail." with "Connect a provider" (`connections.write`). **Elsewhere** (token page): the same block without the secret. The code uses `YOUR_TOKEN`.

### 5.4 Token detail — /app/tokens/[id]

Question: what may this token do, and what is it doing? Primary action: "Edit" (`writable`).

1. **Header:** name; masked prefix; status if not active; Project (link), Environment, Created {time} by {name}, Last used, Expires. Actions: "Edit", then a menu with "Show token", "Rotate…", "Revoke…".
2. **Banner:** "Revoked {time}. Calls with this token get a 401." or "Expired {time}. Set a new expiry to use it again." with "Edit".
3. **Tabs** (`tab`): "Overview" (default), "Limits", "Connect". Revoked tokens have no "Connect".
   - **Overview:** budget bars if any apply, the usage workbench limited to this token (dimensions model, provider, connection, status, tier, meter, line), then the 10 latest requests with "All requests of this token".
   - **Limits:** "In effect" (7.4, not for revoked tokens) first, then "Limits of this token" with the shared editor.
   - **Connect:** the block of 5.3.

- **Edit dialog:** Name, Project (when `showProjects`), Environment, Expires (current value first: "Keep: {date}"), Endpoints. "Allow showing the token again" can only be switched off: "Deletes the stored copy. This can't be undone." Moving to another project: "The limits of {project} apply from now on." Limits are not in this dialog. **Show token:** dialog with the token and "Copy token". Text "This was written to the audit log."
- **Rotate:** "Rotate {name}?" / "The current token stops working within 30 seconds. Apps that use it need the new one. Limits and history stay." / "Rotate token". The result is 5.3 with the title "New token for {name}".
- **Revoke:** "Revoke {name}?" / "Apps that use this token get a 401 within 30 seconds. This can't be undone. Its requests stay in the log." When used in the last 24 hours, first: "It was last used {relative}." / "Revoke token". A token cannot be deleted, only revoked, because the request log refers to it.

## 6. Projects and teams

### 6.1 Projects — /app/projects

Question: which apps use uprox, and what do they spend? Primary action: "New project" (`projects.write` on any team).

- **Filters:** search (`q`), Team (`team`, when `showTeams`).
- **Columns:** Name (second line description), Team, Active tokens, Requests this month, Spend this month, Monthly budget ("24% of $50" with a bar, or "—"; the amount is the column before). Default sort: spend, highest first.
- **One project:** the same table with one row, and the line "Add a project to separate apps, budgets or access."
- **New project** dialog: Name; Team (only when `showTeams`, only teams where the user may; with `teams.write` a typed name offers "Create team “{name}”", and both or neither are created); Description (optional). "Limits" collapsed (`limits.write`), closed line "No limits of its own". Success opens the project. The first extra project adds the toast "{name} created. Tokens now show their project." **Errors:** "Enter a name", "A project with this name already exists in the team" (without "in the team" while only one exists).

### 6.2 Project detail — /app/projects/[id]

Question: how is this app doing, and who can use it? Primary action: "New token" with this project preselected.

1. **Header:** name, description, Team (link, when `showTeams`), Created. Menu (`projects.write`): "Edit…", "Move to another team…" (when `showTeams` and both rights on two teams), "Delete…".
2. **Tabs** (`tab`): "Overview" (budget bars, usage workbench without the team and project dimensions), "Tokens" (list of 5.1 without the project column), "Limits" ("In effect" from `projectEffectiveLimits` with the caption "What a new token in this project gets", then the editor), "Access" (8.4, `members.write` on the project).

- **Move:** "Move {name} to…" with a team picker. "The limits of {new team} replace those of {old team}. People with a role on {old team} lose access, people with a role on {new team} gain it." / "Move project".
- **Delete:** the name must be typed. "Delete {name}?" / "Its {n} active tokens are revoked. Past requests and costs stay in Usage." / "Delete project". For the last project the item is absent.

### 6.3 Teams — /app/teams, /app/teams/[id]

Question: how is the organization divided? Primary action: "New team" (`teams.write`). The list exists only while `showTeams`; before that the route redirects to Projects.

- **First extra team:** button "Add team" on Projects (`teams.write`). Dialog "Add a team": "Teams have their own projects, limits and members. Your current projects stay together in {current name}." Fields "Name of your current team" (prefilled) and "Name of the new team". Button "Create team". Success opens Teams with the toast "{name} created. Teams are in the navigation from here on."
- **Columns:** Name (second line its projects), Projects, Requests this month, Spend this month (with a bar cut by project, as long as the team's spend is beside the others), Monthly budget. Default sort: name.
- **Detail header:** name, Created. Menu: "Rename…", "Delete…". **Tabs:** "Projects" (default, table of 6.1 with "New project"), "Usage" (workbench without the team dimension), "Limits" (only when `limits` is not null), "Access".
- **Only single projects visible:** the page shows those projects and "You see the projects you have access to." No budget, no limits.
- **Delete:** with projects left the item opens "Move or delete the {n} projects of {name} first." with "Show projects". Otherwise "Delete {name}?" / "People lose the roles they hold on this team." / "Delete team". With two teams left, add: "Only {other} remains, so teams disappear from the console."

## 7. Limits: one editor for four levels

Used on Settings (organization), team, project, token, and in the "New…" dialogs. Needs `limits.write` on the scope; without it the same rows are plain text.

### 7.1 Rules against false certainty

1. A field contains only what is stored **on this level**. An inherited value never appears inside a field, not as a value and not as a placeholder. Empty fields have no placeholder.
2. Every row says its state in words: "Set here" or "Not set here".
3. Under each row, one line per level above with its stored value: "Organization: $500 per month". Levels without one are left out; with none at all: "No limit is set above." A level the reader may not see: "Team: not visible to you".
4. The console never computes a combined value and never compares levels. The combined result comes only from the gateway and is shown only under "In effect".
5. After a save, the rows show what the server returned, not what was typed.

### 7.2 Rows

| Row                 | Control                                                            | Rule text                                                                                                 |
| ------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| Daily budget        | amount in USD, "Clear"                                             | "Every level has its own budget. A request must fit all of them. Resets at 00:00 UTC."                    |
| Monthly budget      | amount in USD, "Clear"                                             | "Resets on the 1st, 00:00 UTC."                                                                           |
| Requests per minute | whole number, "Clear"                                              | "Counted per token. The lowest value wins." On upper levels the label is "Requests per minute, per token" |
| Allowed models      | "No restriction here" or "Only these"; then chips with suggestions | "A request must pass the list of every level. End a name with * to match a prefix, such as gpt-*."        |
| Allowed connections | "No restriction here" or "Only these"; then checkboxes             | "A request must pass the list of every level."                                                            |
| Response cache      | "Not set here", "Off", or "Keep answers for" with seconds          | "Repeats an identical answer for free. The nearest level wins."                                           |

- **Budgets and prices:** under the budgets, always: "Only requests with a known price count." When unpriced requests exist: "{n} requests this month have no price and are not counted." with "Set prices".
- **Spend so far** stands under a saved budget as a bar: "$12.40 of $50". When the spend is known, entering a budget below it: "{spent} is already used, so requests are refused right after saving."
- **Empty lists:** "Only these" without an entry shows "Nothing is allowed. Every request is refused." and the save asks "Refuse all requests of {name}?" with "Save anyway". A stored empty list shows the same sentence in the error colour; it can happen when the last allowed connection was deleted. **Unknown models:** a pattern that matches no model of `gatewayModels()` gets "No connected model matches this name." It is a hint, not an error. No hint while the gateway is down. **Aliases:** hint under Allowed models when aliases exist: "An alias passes if its own name or its target is allowed."
- **Errors:** those of `limits.ts`, under the field. "0" as a budget: "Enter at least $0.01, or leave it empty for no limit here."

### 7.3 Saving

- **On a page:** the bar "Unsaved changes" with "Save limits" and "Discard" appears after the first change and stays in view. Success: "Limits saved. The gateway applies them within 30 seconds."
- **In a dialog:** no bar. The values are part of the form.
- **Organization:** the title is "Organization limits", rule 3 is omitted, and the text is "These apply to every request." Lowering a budget there needs no extra confirmation beyond the hint above.

### 7.4 In effect

Read-only table on project and token pages, from the gateway. Title "In effect". Columns: Limit, Value, Set by (link with `limits.write` on that level).

- One row per budget, not a single combined one. Then the rate, cache, and one row per model or connection list.
- Rows without any limit read "No limit set". If nothing is set at all: "No limits apply. This token can spend without a cap."
- Gateway unavailable: "The gateway is not answering, so the limits in effect can't be shown. Saved limits still apply." `not_found`: "The gateway has not loaded this {token or project} yet." with "Try again".
- It reloads 1 second after a save. If it still shows the old state, nothing claims otherwise; "Try again" stays available.

## 8. Members

### 8.1 List — /app/members

Question: who has access, and to what? Primary action: "Invite member".

- **Filters:** search over name and email (`q`), Role (`role`), "Without access" (`access=none`).
- **Columns:** Name (link, "(you)" for oneself; second line email), Access (one line per role: "Admin, whole organization"; "Developer, project Search"; at most 3, then "+{n}"; without any: "No access"), Joined. With one project and one team the line is just the role. Default sort: name.
- **Open invitations** below, only if there are any: Email, Role, Where, Expires, "Copy link", "Withdraw…". Confirm: "Withdraw the invitation for {email}?" / "The link stops working." / "Withdraw invitation".
- **What the roles may do:** collapsed table, the abilities of 8.3 by role, weakest role first.

### 8.2 Invite

Fields: Email; Role; Where (hidden while only one team and one project exist).

- **Role** options carry their description. Only `grantableRoles(access, scope)`. Default Developer.
- **Where:** "Whole organization", then teams, then projects, only scopes with `members.write`. Hint for Admin on a team or project: "On a {team or project}, an Admin can't manage connections, prices, teams or settings."
- **Owner** selected: "Owners can change everything, including settings and other owners."
- **Button** "Send invitation". Result with mail: toast "Invitation sent to {email}". Without mail (`emailed` false): the dialog stays with "No email was sent. Share this link with {email}. It works for 7 days." and "Copy link".

### 8.3 Member detail — /app/members/[id]

Question: what can this person do? Primary action: "Add role".

1. **Header:** name, email, Joined. Menu: "Remove from uprox…" (`members.write` on the organization, not oneself).
2. **Roles:** table Role (select when `editable`), Where, "Remove". "Add role" opens Role and Where. One role per place: choosing a place that has one says "Replaces {role} there."
3. **What this adds up to:** the abilities, computed with `can()` from the bindings and grouped by where they apply and the role that grants them: "Everywhere through Admin", "Team Core, project Search through Developer", and last "Not allowed".

- **Abilities and their permission:** "See usage and costs" (`usage.read`), "See requests" (`requests.read`), "See tokens" (`tokens.read`), "Create and change own tokens" (`tokens.write.own`), "Change everyone's tokens" (`tokens.write.any`), "Manage projects" (`projects.write`), "Set limits" (`limits.write`), "Manage members" (`members.write`), "Manage connections and aliases" (`connections.write`), "Set model prices" (`prices.write`), "Manage teams" (`teams.write`, only while `showTeams`), "Change settings" (`settings.write`).
- A reader with `members.write` only on a team or project sees "You only see roles in {scopes}. This person may have more." above the list.
- **Changing a role** saves at once and confirms before Owner or Admin on the whole organization: "Make {name} {role}?" with what they gain. Changing one's own role: "You may lose access to this page." **Remove a role:** "Remove {role} on {where} from {name}?" If it is the last: "{name} keeps the account but can't see anything."
- **Remove a person:** "Remove {name} from uprox?" / "The account and its roles are deleted. Tokens {name} created keep working." When there are active ones: "{n} active tokens" links to the filtered list. / "Remove member"
- **Last owner:** the select and "Remove" are absent, with the text "The last owner can't be changed. Make someone else an owner first."

### 8.4 Access tab on projects and teams

Table: Name, Role, From ("This project", "Team {name}", "Whole organization"). Roles from above are plain text with a link to the member. Button "Add person": an existing member or an email address. An address without an account becomes an invitation for this scope. A reader without `members.write` above it sees only roles set here, with "Roles from higher levels are not listed."

## 9. Models and connections

### 9.1 Models — /app/models

Question: which models can we call, and what do they cost? Primary action: "Set price" (`prices.write`) on the tab Models, "New alias" (`connections.write`) on the tab Aliases (`tab=aliases`).

- **Unpriced traffic** above the table, if any: "{n} requests have no price. They are missing in costs and budgets." The models with their counts, each with "Set price". When prices exist by now: button "Price {n} past requests", with "This adds {n} requests to spend and budgets, also to the current ones." (`prices.write`).
- **Filters:** search (`q`), Provider (`provider`), "Available" or "All known" (`show=all`; default Available = listed by a connection), context "Standard" or "Long" (`card=long`).
- **Columns:** Model (copy button), Served by (connection labels, highest priority first), Input, Output, Cache read, Cache write (USD per 1M tokens; the fallback as "0.30 auto"), Price ("Default", "Custom", "No price"). Default sort: name.
- **Side panel** (`model={name}`): both price cards, the long-context threshold, largest answer, the names to call it by ("gpt-5.4", "azure-eu/gpt-5.4"), and "Edit price" or "Reset to default…". Reset: "Reset the price of {model}?" / "New requests use the default: {in} in, {out} out. Past costs don't change."
- **Price dialog:** Model, Input, Output. "Advanced": Provider, Cache read, Cache write, long context (threshold, four prices), Largest answer. Hint on Model: "Also matches longer names that start with it. The longest match wins." Blank cache prices: "Blank uses 0.1× input for reads and 1.25× for writes."
- **"Update prices"** in the menu, when the sync is on: "Prices updated, {n} models." or "The price list could not be loaded. The current prices stay."
- **Gateway unavailable:** "Available" can't be computed. Show All known with "The gateway is not answering, so it is unknown which models are available." **No connection:** "No provider is connected yet." with "Connect a provider".

### 9.2 Connections — /app/connections

Question: which provider accounts do we use, and do they work? Primary action: "Connect a provider". The whole page needs `connections.write`.

- **Table in the order the gateway uses:** Label (second line slug, monospace), Provider, Address (host, or "Default"), Key ("…a1b2", or "No key"), Models (count from `gatewayModels()`), Priority, Last test (this visit only: "OK, 42 models" or "Failed: {message}"), menu. Not sortable: the order has a meaning. Caption: "When several connections serve a model, the highest priority is used." **Row menu:** "Test", "Edit…", "Replace key…", "Requests" (filtered), "Delete…".
- **Connect dialog,** step 1: provider list from `providers.ts` as plain rows. Step 2, title "Connect {provider}":
  - Azure, Ollama, Custom: "Address". Hints: Azure "The endpoint of your Azure resource. Models are called by their deployment name." Ollama "For example http://ollama:11434". Custom "The base URL of an OpenAI-compatible API, including its path, such as /v1."
  - "API key", masked, with "Show". Ollama: "User" and "Password" (both optional).
  - "Advanced": Label (default: provider name), Slug (follows the label; "Used in model names: {slug}/{model}"), Priority (default 0), "This server supports the Responses API" (Ollama and Custom).
  - A second connection of the same provider shows Label and Slug outside "Advanced".
- **Button "Connect".** It saves, then tests: "Saving…", "Testing…". OK: "{label} works. {n} models found." (without the second sentence when the count is null) and "Done". Failed: "Saved, but the test failed: {message}" with "Replace key", "Keep anyway" and "Delete". Gateway unavailable: "Saved, but not tested. The gateway is not answering: {reason}"
- **Edit:** another host asks for the key again under the address: "Enter the key again to use another host." Changing the slug: "Clients that use {old}/… must change to {new}/…". Slug in use by an alias: the server's message, with a link to the alias. **Replace key:** "The old key is overwritten." Then the same test.
- **Delete:** "Delete {label}?" / "Models that only this connection serves stop working. It is also removed from every allowed list; a list that becomes empty refuses all requests." / "Delete connection". If an alias uses it, only the server's message and "Show alias".
- **Empty:** the provider list of step 1 directly on the page, under "Connect your first provider".

### 9.3 Aliases — /app/models?tab=aliases

Question: which model names do we define ourselves, and what is behind them?

- **Columns:** Name, Targets in order ("claude-opus-5-6 then azure-eu/gpt-6.2-sol"), menu ("Edit…", "Requests" as a search for the name, "Delete…"). Default sort: name.
- **Dialog:** Name (hint "Clients send this as the model"), then "Targets, tried in order": a numbered list. Each entry has a combobox (models, and "slug/model" when several connections serve one; free text allowed), "Move up", "Move down", "Remove". Below it "Add fallback", at most 10.
- **Order by keyboard:** the two move buttons are the main way, not a fallback for dragging. After a move, focus stays on the same button of the moved entry and a live region says "{model} is now number {n} of {m}". At the ends the button stays focusable with `aria-disabled`. A drag handle is optional on top. **Text under the list:** "The next target is used only if the one before fails before its answer starts. A target whose connection the token may not use is skipped." **Hints per target:** "No connection serves this model." An alias as a target: "This is an alias. Targets must be real models."
- **Errors:** those of `aliases.ts`. A duplicate target: "Already in the list". **Name equals a real model:** "This replaces the model {name} for all clients."
- **Delete:** "Delete {name}?" / "Requests for {name} fail with a 404." or, when a model has the same name, "Requests for {name} go to the model again." / "Delete alias".
- **Empty:** "No aliases yet" / "An alias gives a model your own name and a fallback if a provider fails." / "New alias".

## 10. Usage — /app/usage

Question: what drives our costs? No primary action; "Export CSV" is in the header. Needs `usage.read`. The logic of today's workbench stays (`loadUsageAnalysis`, `url.ts`, remembered window).

1. **Toolbar,** sticky: Range (the presets beside a calendar that shows the days they cover; picking a first and a last day there applies a custom range), Group by, "Add filter", active filters as chips, "Refresh". URL as today: `range, from, to, bucket, group, f, metric`, plus `chart` and `view`.
2. **Figures:** one row of six equal columns, so that all of them are read at a glance: Spend, Requests, Tokens, Failed and refused (share of requests), Provider cache (share of input), Response time (median). Under each value stands what it is made of ("{$} per request", "{n} succeeded", "{n} in, {n} out", "{n} failed, {n} refused", "{n} of {n} input", "95% within {time}") and its change against the window before. Today, this month and year to date are compared with the day, month or year before up to the same time of day and date, last month with the whole month before, everything else with the equally long window that ends where it starts. The line above says which dates are shown and which they are compared with. Without requests in that window the line says so once and no change is shown. Spend, Requests and Tokens are the switch of the chart: they stand on a line, which is in the text colour under the chosen one. At the bottom of every column small bars show the course of the figure over the intervals of the chart, blue for the chosen one and grey for the others. Pointing at the chart turns all six into the figures of that point in time and marks its bar; nothing moves. Neutral colour, because more spend is not an error.
3. **Budgets** in view, only if any: "Organization, monthly", "$120 of $500", a bar and the percentage, in two columns. The period is its own, not the selected range; the caption says so and when monthly budgets reset.
4. **Chart:** by group with the chosen figure, "Show as" stacked "Bars" (default), stacked "Area" or "Lines"; the interval on the right, and which one "Automatic" is; the 8 largest groups plus "Others", or the ninth by name when it is the only one left. The legend shows shares. Below it a visually hidden table with the same data.
5. **Tabs** (`view`): "Breakdown" (default; Name, Spend, Share with a bar whose full length is all spend, Requests, Input, Output, Cost per request, sorted by spend; money has the same decimals in every row, and less than that is "<$0.01"), "Peak hours" (weekdays by hours as a heat map of the chart's metric; busiest hour, weekday and time of day, weekend share, most requests in a minute; the only place that uses the reader's time zone instead of UTC, and it says so), "Speed and errors" (response time, time to first byte, output speed, shares of failed and refused requests, uprox cache hits; response time over time; failed and refused by status), "Changes", "Composition" as ranked bars instead of rings, "Model efficiency" (cost per request and per 1M tokens, output ratio, cache share, median and 95th percentile duration), "Token types". While the page is too narrow for all columns, Breakdown leaves out Share and Model efficiency leaves out Cost per request, because both are shown elsewhere on the page; long names are cut.

- Dimensions that have only one value are not offered. Names link to their detail page, "Show requests" opens the Requests page with the matching filter.
- **Empty:** "No requests in {range}." / "Last request: {time}." / "Show last 7 days", "Show last 30 days" and "Clear filters".
- **Mobile:** the toolbar becomes one button "Range and filters ({n})" with a sheet. The figures form two columns, three on a tablet. The chart keeps 200px of height.

## 10a. Account — /app/account

Opens from the account menu, for every role. Changes the own password with the current one: "Current password", "New password", "Change password". Success: toast "Password changed. Other browsers were signed out." An SSO account sees "You sign in with SSO, so there is no password to change here." An admin creates a link for someone else on the member page, "Create password link…".

## 11. Settings — /app/settings

Question: what applies to everyone? Two sub-pages: "General" and "Audit log". Someone with `limits.write` only on a team or project is redirected to the audit log and sees no sub-navigation.

### 11.1 General

Sections with the title on the left and one row per setting on the right, each section with its own form and "Save", which is disabled until something changes. No global save button.

- **Organization limits** (`limits.write`): the editor of 7.
- **Budget alerts** (`settings.write`): switch "Email when a budget runs low". "First email at {80} % of a budget. A second one follows when it is used up." Field "Also send to (optional)". Text "Owners and admins always get it." Without mail set up the switch stays usable, with "No mail server is configured, so no email is sent. Set the SMTP variables in the environment."
- **Request log** (`settings.write`): "Delete requests after {n} days". Empty keeps them forever. The rule says that Usage loses them too.
- **Security** (`settings.write`): switch "New tokens can be shown again", hint "Stores an encrypted copy. Existing tokens don't change." With SSO also the switch "Anyone who signs in with {SSO} gets an account", hint "Off: only invited people. New accounts start without a role."
- **Success:** "Saved" beside the button until the next change. Admins without `settings.write` see only the limits.

### 11.2 Audit log — /app/settings/audit

Question: who changed what? Read-only. Needs `members.write` on some scope; `listAudit` decides which entries.

- **Filters:** search over person, name and detail (`q`), Type (`type`: Token, Project, Team, Connection, Alias, Price, Member, Invitation, Settings), Range (`range`). **Columns:** Time, Who (email, or "uprox" without an actor), What (sentence), Details, IP address. Newest first, "Load more".
- **Sentences** come from `action`: "created token {name}", "rotated token {name}", "showed token {name}", "changed connection {name}", "removed a role from {name}". Details list changed fields with the labels of 7.2, not column names. An unknown action shows its raw key. Names link to entities that still exist.
- **Empty:** "No changes recorded yet." **Note:** "Requests to models are under Requests."

## 12. Work packages

Five packages, buildable in parallel. A package edits only its paths. `F/` stands for `src/lib/features/`, `R/` for `src/routes/`. Each route's `+page.server.ts` belongs to its page; `src/lib/server/` and `hooks.server.ts` belong to the server work, `src/lib/components/{ui,form,layout,data}/` and `R/layout.css` to the visual system. No package edits those; what is missing is built inside the package. Unit tests of a feature folder go with it, including the removal of tests for deleted code. `F/pricing/pricing.ts` stays where it is, because `src/lib/server/model-prices.ts` imports it.

| Package                   | Routes                                                                                                                                                | Feature folders and files                                                                 | Deletes                                    |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------ |
| A Entry, shell, members   | `R/+page.server.ts`, `R/+layout.svelte`, `R/+error.svelte`, `R/{setup,login,invite,signout}/`, `R/app/+*` (layout, error, Overview), `R/app/members/` | `F/auth`, `F/shell`, `F/overview`, `F/members`, `src/lib/nav.ts`, `src/lib/nav-access.ts` | `R/app/connect`                            |
| B Tokens, projects        | `R/app/tokens/`, `R/app/projects/`                                                                                                                    | `F/tokens`, `F/connect`, `F/projects`                                                     | `R/app/services`                           |
| C Limits, teams, settings | `R/app/teams/`, `R/app/settings/` (with `audit/`)                                                                                                     | `F/limits`, `F/teams`, `F/settings`, `F/audit`                                            | `R/app/{policies,audit}`, `F/policies`     |
| D Requests, usage         | `R/app/requests/` (with `entries/`), `R/app/usage/`                                                                                                   | `F/requests`, `F/usage`, `F/budget`, `src/lib/request-view.ts`                            | —                                          |
| E Models, connections     | `R/app/models/`, `R/app/connections/`                                                                                                                 | `F/pricing`, `F/aliases`, `F/connections`                                                 | `R/app/{pricing,providers}`, `F/providers` |

Shared pieces. Owners create the file with these props first; users import it by this path and never copy it.

| Piece (path below `src/lib/features/`)    | Owner | Used by | Props and contract                                                                                                                                          |
| ----------------------------------------- | ----- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Layout data (`R/app/+layout.server.ts`)   | A     | all     | `{ version, user, bindings, showTeams, showProjects, gatewayUrl }`; pages test with `can()` from `#lib/permissions.ts`                                      |
| `members/access-list.svelte`              | A     | B, C    | `{ scope, members, invitations, roles }`; posts to `/app/members?/setBinding`, `?/removeBinding`, `?/invite`                                                |
| `tokens/token-create.svelte`              | B     | A       | `{ projects, defaults, inline?, oncreated }`; the form and the created view; posts to `/app/tokens?/create`                                                 |
| `connect/connect-snippets.svelte`         | B     | A       | `{ baseUrl, models, aliases, token? }`; without `token` it shows `YOUR_TOKEN`                                                                               |
| `projects/project-table.svelte`           | B     | C       | `{ projects, hideTeam? }`                                                                                                                                   |
| `teams/first-team-dialog.svelte`          | C     | B       | `{ open, currentTeam }`; posts to `/app/teams?/group`                                                                                                       |
| `limits/limits-editor.svelte`             | C     | B, C    | `{ level, limits, parents: { level, name, limits \| null }[], connections, models, spent?, unpriced?, readonly?, embedded? }`; field names of `parseLimits` |
| `limits/limits-in-effect.svelte`          | C     | B, D    | `{ result: GatewayResult<EffectiveLimits>, connections, only?: 'budget' \| 'access' \| 'rate' }`                                                            |
| `requests/request-list.svelte`            | D     | A, B    | `{ rows, showProjects, compact? }`; rows link to `/app/requests?request={requestId}`                                                                        |
| `requests/first-request.svelte`           | D     | B       | `{ tokenId }`; the live line of 5.3                                                                                                                         |
| `R/app/requests/entries/+server.ts`       | D     | D       | GET with the filter parameters of `request-view.ts`; `{ entries, nextCursor }`, filtered by `access.visibility('requests.read')`                            |
| `usage/components/usage-workbench.svelte` | D     | B, C    | as today: `{ analysis, view, exportPath?, rowLabel?, budgets?, budgetThreshold? }`                                                                          |
| `budget/components/budget-gauge.svelte`   | D     | A, B, C | as today: `{ statuses, threshold }`                                                                                                                         |
| `connections/connect-dialog.svelte`       | E     | A       | `{ open, providers, existing, onconnected }`; posts to `/app/connections?/create` and `?/test`                                                              |
| `connections/provider-list.svelte`        | E     | A       | `{ providers, onselect }`                                                                                                                                   |

- **Set a price from elsewhere:** link to `/app/models?price={model}`, which opens the price dialog. **Posting to another route:** `form` is not updated there. Read the result in the own `use:enhance` callback and call `invalidateAll()`.
- **Order of merging:** C and D first (their pieces are used most), then E and B, then A. Until a piece exists, import it by its path; the type check of a package is final only after its owner has merged.
- **Known gaps, not to be hidden in the UI:** the request log has no column for the level that refused; the text of the gateway must name it. `RequestRow` has no context tier, so the panel does not show one.
