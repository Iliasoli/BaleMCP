# V1 Statement

An isolated branch on the V2.6.9 native backend. Official interactive Codex, a separate custom Responses-compatible API configuration, a terminal operator console and a private browser tool dashboard. All existing native tools and their local permission gates remain available in the original HTTP mode and manual console (automatic event replies remain a trusted webhook-task capability). This is not a general-purpose API gateway and never extracts, forwards or repurposes Codex OAuth tokens.

## Start here (Linux / SSH)

Use a dedicated non-root user and a supported region/account. Keep existing native state; do not copy credentials between users, delete a lock or clear a cooldown. Stop the old HTTP/stdio service and tunnel before starting a Statement console, GUI or Codex session with the same native state. One process owns the native session.

    git fetch origin
    git switch --track origin/v1-statement
    cd native
    npm install --ignore-scripts --no-audit --no-fund
    npm test
    npm run statement

First launch opens enrollment if necessary and the unified permission wizard. Existing choices are defaults, new permissions off by default. Review all selections and type APPLY STATEMENT once. To change them later: npm run statement:setup. The same wizard can optionally enroll verified channels and individually consented private event sources, and select channel event/image/GIF permissions. The original --add-channel / --add-private-chat commands remain available while stopped. Channels are read-only; "automatic channel reply" is not a supported native capability. Channel notifications are supported through the existing verified HTTP webhook configuration. The wizard never authorizes third-party content sharing without your confirmation or changes individual chat enrollment without your explicit choices. Existing moderation, exact draft approval, SWA, rate limits, journal and backoff remain in force.

## Codex

Install the official CLI in an eligible environment (if missing): npm install -g @openai/codex. Device-code sign-in may need enabling in ChatGPT security settings. Use npm run statement:login or menu option 3, then follow the official login instructions on your own browser. The official CLI owns authentication in a separate CODEX_HOME. Do not copy auth.json or share access tokens. Codex launches with a read-only Bale MCP catalog and read-only shell sandbox / on-request approvals. It can read approved group/channel data, but cannot call native write/draft tools via this catalog. Each interactive Codex session requires a local SHARE confirmation. Before sharing content with an AI provider, obtain participant permission. The official interactive CLI is not a background general-purpose chatbot API. Use the manual operator console for writes; use existing owner-authorized webhook tasks for automatic replies.

Custom provider (Responses API protocol, not arbitrary Chat Completions-only endpoints):

    export STATEMENT_API_BASE=https://your-trusted-provider.example/v1
    export STATEMENT_API_MODEL=your-model
    read -rsp 'Provider API key: ' STATEMENT_API_KEY; echo
    export STATEMENT_API_KEY
    npm run statement:custom
    unset STATEMENT_API_KEY

Separate Codex home, no ChatGPT credentials passed to custom provider. The provider receives prompts and any model-selected approved read outputs; review its terms, privacy, pricing and eligibility. Use only a trusted provider you control or explicitly trust. Never expose a public model endpoint.

## Operator console and GUI

npm run statement:console displays a numbered tool catalog, exact input schema, request preview, typed EXECUTE confirmation for review/write operations and native results. Prepare a draft first for normal writes; then review the returned draft and call its corresponding execute tool with exact fields. SWA requires a genuine current owner command. Never retry uncertain writes.

npm run statement:gui starts a local dashboard on remote loopback port 18083. Forward it from your local machine using SSH (substitute actual server port and user):

    ssh -N -L 18083:127.0.0.1:18083 -p YOUR_SSH_PORT YOUR_USER@cz-prg01.altare.global

Open the exact private URL including its random fragment printed by the server. Do not share it. No public bind, no tunnel required for this GUI, no key in browser storage, per-request bearer, origin checks, one-time request preview. Close the console before restarting HTTP mode. The dashboard is a tool operator, not an AI chat web interface.

To restore existing webhook mode, stop Statement, then start the original server and tunnel from the native directory:
    tmux new-session -d -s balemcp-http 'node server.mjs --http'
    tmux new-session -d -s balemcp-http-tunnel 'bash linux/run-http-tunnel.sh'
Use only when the HTTP token/tunnel were already configured and rate-limit cooldown is clear. Never run two instances using the same state.

## Validation

npm test includes Statement permission/dependency tests, cancellation and read-only catalog allowlist tests. Real Codex login/provider, browser dashboard, and live Bale operations require testing on the target server. No local autonomous Codex reply worker or channel write capability is included.
