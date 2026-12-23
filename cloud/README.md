# BaleMCP V3.0 Cloud Alpha — 3.0.0-alpha.1

**Source candidate, not production-ready or a public signup service.** No migration of existing accounts. Start with synthetic workers and then invitation-only, consenting testers if Bale permits the intended integration. Do not deploy personal-account automation as a hosted service until the relevant permission and terms have been established. A third-party native SDK is not proof of an official API.

## What is implemented

- Rust/Axum gateway, bounded async HTTP, public static discovery and OAuth protected-resource metadata. Every tool invocation uses live RFC 7662 token introspection at a configured HTTPS authorization server. Reject inactive, expired, wrong-issuer, wrong-audience or insufficient-scope tokens. No OAuth access-token cache, issuance, password collection or public OTP endpoints.
- Exact issuer subject -> one configured Bale account and one dedicated worker. No caller-supplied worker address, account identifier, or token. Unique subjects, accounts, worker ports and internal bearer tokens; maximum three enrolled accounts in Alpha. Gateway replaces external access token with internal worker token. Checks authenticated worker's account-binding response header and never forwards it.
- Native --cloud-http accepts only a dedicated non-root Linux worker home, expected enrolled account, read-only policy and loopback port 18100–18199. Existing V2.6 commands and 50-tool standalone mode remain separate. Only status, approved aliases, group info and recent history (up to 20 messages) are exposed. Native worker and gateway independently reject other tools. No writes, event subscriptions, private chats, channels, arbitrary recipients, account changes, or login tools. No background monitors, webhook deliveries or queues in Alpha.
- V2.6 verified RAM cache, scoped message invalidation, shared RPC limiter and persistent cooldown/third-strike manual hold remain per worker. Alpha sets a 1-second minimum gap and 5 RPC attempts per rolling minute per running worker; at most 3 workers. Gateway separately permits up to 60 token-introspection attempts/minute, 20 admitted tool requests/minute globally, 10/minute per tenant, one in-flight request per tenant and eight concurrent introspections. These are local conservative ceilings, not verified upstream quotas. In-memory request windows reset on restart; never restart to evade a limit. There is not yet a distributed RPC-wide limiter across processes.
- The gateway binds loopback only. No raw public worker ports. There is no session secret in the repository or config example. Secrets are read from private owner-only regular files; runtime errors do not echo them. No database or permanent message archive.

## OAuth provider and account enrollment are different

The gateway is an OAuth resource server, not an authorization server. Use an established provider that supports the MCP client's OAuth 2.1 flow, authorization code + PKCE, resource indicators, discovery, appropriate client registration (e.g. CIMD/DCR or supplied client credentials, depending on client), and RFC 7662 introspection. Configure a separate resource with the exact canonical HTTPS MCP URL as its token audience and scope bale.read. The provider must return active, iss, sub, aud (string or string array), exp (seconds), scope (space separated), and optionally nbf from access-token introspection. Some providers omit iss or aud by default; configure claims or do not use that provider. Exact issuer string must match provider metadata, including trailing slash. Only real human login subjects should be enrolled; disable service-account grants for this resource. The gateway authenticates to introspection with its own confidential client credentials, distinct from ChatGPT's OAuth client.

A consenting account owner may connect their own Bale session only via an explicitly permitted enrollment flow. The inherited --enroll is a local interactive native client flow; when supported by Bale it requests a login code for the account owner's number, and the owner enters their own code and approves any matching login prompt privately. It selects one existing authorized group. Never ask a user to send an OTP to a bot, chat, model, email, operator, or hosted form. Do not enroll someone else's account, collect exported sessions, automate OTP collection, or use login attempts to evade limits. This Alpha has no self-service web enrollment; platform-approved linking is a later milestone. The official Bot API is a separate alternative and does not provide arbitrary personal-account history.

## Isolation and trust boundaries

Use a **new Altare sandbox**, not the existing personal V2.6 sandbox. Do not copy /home/bale, /home/balegem, their state, tunnel IDs, runtime keys or bearer tokens. Only trusted administrators may access the host. A Linux UID is basic process/file isolation, not a hardened tenant sandbox; do not grant shell access on the shared Alpha host to untrusted users. Before remote account enrollment for real users, provide independently reviewed private owner-controlled enrollment or stronger isolation (separate VM/container with restricted network and filesystem) and confirm provider capability. Host root and a compromised gateway can potentially access user data; OAuth does not eliminate trust in the operator. Session files are permission-protected, not encrypted at rest. Do not onboard production data before this risk is addressed. Use synthetic data for initial tests.

## Build and test on an isolated development sandbox

Prerequisites: Linux, Git, Node.js >=22, recent stable Rust/Cargo and a C toolchain. Build as an unprivileged user, not root. Install Rust using its official installation documentation if unavailable. No public port or Bale credentials are needed to run tests.

    git clone --branch v3.0-cloud-alpha --single-branch https://github.com/Iliasoli/BaleMCP.git BaleMCP-Cloud
    cd BaleMCP-Cloud
    git rev-parse HEAD
    cd native
    npm install --ignore-scripts --no-audit --no-fund
    npm run setup
    npm test
    cd ../cloud
    cargo test
    cargo build --release

The Cargo.lock must be generated, reviewed and retained before a repeatable deployment (not included in this initial source candidate). After that use cargo test --locked and cargo build --release --locked. The new Rust tests include live loopback HTTP mock OAuth introspection and two independent fake workers; they do not contact Bale. Do not continue if a test fails. This branch has not been compiled by the authoring environment and has not been tested with a real OAuth provider or live multi-user Bale traffic.

## Operator provisioning outline (only after build/security gates)

Use administrator-provisioned identities and root-owned, read-only deployment code, with separate runtime directories. Never run the gateway or workers as root. The following is an outline for a fresh Linux sandbox; adapt the absolute executable paths and service supervision to the sandbox. Do not copy existing personal credentials.

Example OS identity layout:

    /opt/balemcp-cloud/                            # reviewed code, root-owned, not writable by workers
    /var/lib/balemcp-cloud/gateway/                 # gateway-owned, mode 0700
    /var/lib/balemcp-cloud/workers/alpha-a/          # worker A-owned, mode 0700
    /var/lib/balemcp-cloud/workers/alpha-b/          # worker B-owned, mode 0700

For each separately authorized test account, create a dedicated OS identity with its home exactly /var/lib/balemcp-cloud/workers/<slug> (slug matches [a-z][a-z0-9-]{0,30}). Do not enable send, events, channel or private chat features. The account owner performs local interactive enrollment under that identity in a private, approved environment:

    node /opt/balemcp-cloud/native/server.mjs --enroll
    node /opt/balemcp-cloud/native/server.mjs --init-http-token
    node /opt/balemcp-cloud/native/server.mjs --connection-status

Do not request new OTPs if any rate-limit cooldown is active. Honor persisted holds. An operator must independently verify the owner's consent, the actual account ID and the OAuth subject binding; never bind based on a phone number or display name alone. Keep the mapping admin-controlled. Use synthetic workers if private enrollment cannot be provided securely.

Start the first worker under its own OS identity, using the actual verified numeric account ID (placeholder below) and unique private port:

    BALE_CLOUD_EXPECT_OWNER=10 BALE_CLOUD_WORKER_PORT=18101 node /opt/balemcp-cloud/native/server.mjs --cloud-http

The second worker uses its own ID, OS identity and port 18102. Do not put these ports in the Altare Network page. The native process will refuse the ordinary /home/bale home, root, an unexpected account or write-enabled enrollment.

Configure the gateway separately under its own non-root identity. Use config.example.json as a template, replace every example value, save as an absolute private file (0600, gateway-owned). The secret files must be absolute, gateway-owned 0600 files inside a gateway-owned 0700 directory. The authorized operator copies only each newly created worker HTTP bearer token to its matching gateway secret file using a secure local installation mechanism, not logs or chat; do not copy any Bale session JWT or worker state. Use distinct tokens. Set OAuth introspection credentials from your provider, not a model API key.

    /opt/balemcp-cloud/bin/balemcp-cloud /var/lib/balemcp-cloud/gateway/config.local.json

With all services still private, check the gateway health and static resource metadata:

    curl -fsS http://127.0.0.1:8080/health
    curl -fsS http://127.0.0.1:8080/.well-known/oauth-protected-resource/mcp

Missing bearer token must get 401 on a valid tools/call request, without reaching any worker. Use an actual test OAuth login and confirm subjects A and B see only their own approved group, invalid audiences and scopes fail, and the gateway rejects ordinary V2.6 workers. Do not place real access tokens in shell history or terminal transcripts. Test that provider-side revocation immediately denies further requests; already admitted in-flight operations may complete.

## HTTPS and client connection (later gate)

The gateway is loopback-only by design. When approved for network tests, put a reviewed HTTPS reverse proxy/ingress in front of it. Use a single canonical HTTPS origin, protect the ingress against abusive request volume, enforce body/time/concurrency limits, and disable Authorization/body/query logging. Only publish the proxy's intended port and hostname; never publish the worker ports or loopback gateway directly. Configure the OAuth resource to the exact public /mcp URL and verify discovery and TLS. Altare's Network HTTPS domain functionality can be used if the chosen setup meets these requirements. No public exposure is performed by this branch.

Configure the MCP client's OAuth client registration with the provider. The gateway exposes public, static initialize and tools/list; all four tools declare OAuth bale.read. Account data is returned only after access-token validation. Test with the specific MCP client before any distribution; production plugin approval and availability are separate requirements.

## Removal and recovery

For Alpha, stop the gateway, remove the subject mapping, revoke the provider authorization and worker bearer token, then restart without that mapping. Stop the worker and revoke its Bale session via the account owner's own account controls. Safely delete its state according to the agreed retention policy. No other user's worker should be affected. Revocation and deletion UI are not implemented. Inspect saved cooldown offline; never reset strikes or clear state to evade upstream rate limits.

## References

- MCP Authorization: https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
- OpenAI plugin authentication: https://developers.openai.com/plugins/build/auth
- Altare sandbox networking: https://docs.altare.gg/sandboxes
- Rust installation: https://www.rust-lang.org/tools/install

See ROADMAP.md for go/no-go milestones.
