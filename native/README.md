# BaleMCP V1 Native (experimental)
 
This is a browserless Node.js 22+ source port for Windows and Linux/Altare. It uses the MIT-licensed [Zellias/balejs](https://github.com/Zellias/balejs) WebSocket and gRPC-web transport pinned to commit `c288e695f4f1fd4229b05a1a582c8b86e7ad8157`. The setup script extends only the protobuf definitions used by the bridge. It does not redistribute the upstream SDK: its code, copyright and license remain in the local git checkout. Protocol field layouts were cross-checked against the independent public Bale protocol references. Bale's private RPC API is unofficial and subject to change; use only with your own account, authorized data, and in compliance with Bale's rules.

**Status:** live OTP enrollment, RPC connectivity and 20-message retrieval through ChatGPT have been confirmed on Altare. Native sends, replies, reactions, sender enrichment and additional read tools still need live verification. No executable binaries are provided. Do not treat this as a drop-in replacement for the tested browser adapter. No Chrome, Playwright, Xvfb, VNC or Chrome sandbox changes.

## Linux / Altare

Run as the dedicated non-root user, with Node.js 22+, npm, git, bash, tmux and util-linux (flock). Altare's systemd is not needed. From your SSH terminal:

```bash
git clone https://github.com/Iliasoli/BaleMCP.git ~/BaleMCP
cd ~/BaleMCP/native
bash linux/setup.sh
node server.mjs --enroll
node server.mjs --check
```

The first command in the setup script installs dependencies; the SDK build fetches a pinned commit. Installation and tests require network access to GitHub/npm. If the codec tests are skipped, the SDK was not built; do not proceed.

Enrollment prompts for your existing account's phone number and login code in the local SSH terminal. It lists only explicitly verified groups locally. Select one group and give it an alias. No sign-up, automatic OTP requests during MCP calls, password or code in ChatGPT, or browser session transfer.

Stop the Windows tunnel before starting a replacement using the same tunnel ID. Download the official Linux AMD64 tunnel runtime from your existing Secure MCP Tunnel setup, transfer it to your VPS (e.g. with SCP), and make it executable. The official runtime is not included. Do not copy the Windows executable.

```bash
chmod +x ~/tunnel-client-runtime
node server.mjs --enable-send
node server.mjs --enable-swa
bash linux/configure.sh
bash linux/start.sh
tmux attach -t =balemcp-native
```

Use Ctrl+B then D to detach. Stop with `bash linux/stop.sh`; keep the Altare sandbox running. Runtime crashes restart after 15 seconds; a sandbox restart requires manually starting again. Health endpoint: `curl -fsS http://127.0.0.1:18080/readyz`. No public VNC or MCP port.

## Windows

Install Node.js 22+, Git and the official Windows tunnel runtime. Use PowerShell from a path you own:

```powershell
git clone https://github.com/Iliasoli/BaleMCP.git
cd BaleMCP\native
.\windows\setup.ps1
node server.mjs --enroll
node server.mjs --check
node server.mjs --enable-send
node server.mjs --enable-swa
.\windows\configure.ps1
.\windows\start.ps1
```

If local script execution is blocked, review the scripts and use your organization's approved PowerShell execution policy. The tunnel key is encrypted with Windows user-bound DPAPI. Keep the PowerShell window running, or use your own trusted service/scheduler.

## 20 tools

- bale_open, bale_status, bale_approved_chats, bale_close
- bale_read_recent (50), bale_read_history (200 per call, bounded pages)
- bale_message_details (matching quote replies, reaction participants available from history, optional nonincrementing view count)
- bale_prepare_send, bale_send_approved
- bale_send_swa (explicit current human SWA command, locally enabled)
- bale_prepare_action, bale_execute_action (quoted replies and reactions, subsequent approval)

Reader identities are not supported. Names may be missing, reaction lists may be incomplete, and history pagination may stop early. Missing counts remain unknown. All writes are journaled before dispatch, rate limited to one every 30 seconds, and identical writes are blocked for 24 hours. An uncertain result is never automatically retried. Host approvals remain in force; the bridge cannot independently authenticate the human's chat text and relies on a trusted host for approval/SWA provenance.

## State and recovery

State resides outside the repository at `~/.balemcp-native` (Windows: `%USERPROFILE%\.balemcp-native`). Linux state files are owner-only. Windows account-folder ACLs must be restricted to the user; Bale session token storage is not encrypted at rest by this implementation. Do not share the directory, mount it into untrusted workloads, or upload it to GitHub. VPS operators may have access to your VM/container and its storage. Use a private, trusted host.

Stop the runtime before changing configuration. `node server.mjs --relogin` renews the token only for the same enrolled account and group. `--disable-send` disables all writes and SWA; `--disable-swa` disables SWA only. A truly mismatched owner is not silently replaced. A local state lock prevents concurrent server/CLI instances; the runtime may recover a stale lock if the PID is no longer alive. Do not manually remove a lock while another instance runs.

## Verification

Run `npm test` after setup. Policy tests do not require Bale. Codec tests require the built SDK and exercise actual protobuf serialization. The live integration remains experimental; the Altare read path has been verified. If the native API fails, stop and retain the working browser edition on Windows; do not disable browser security as a workaround.

No credentials, browser profiles, group data, or tunnel binaries are included in this repository.

### Native login diagnostics

If enrollment fails before the OTP prompt, update the checkout and rebuild the patched SDK with `npm run setup`, then run `npm test`. The login error includes its stage plus an allowlisted RPC/network code, never raw response bodies, phone numbers, OTPs, or tokens. Repeated login attempts may be rate limited. To test connectivity without sending an OTP, use `curl -sS -o /dev/null -w 'HTTP %{http_code}\\n' --connect-timeout 10 --max-time 20 https://next-ws.bale.ai/`. Any HTTP response establishes basic connectivity, not authentication success. Do not disable TLS verification.

If Bale shows a login approval notification, keep the current enrollment terminal open. Only approve a notification that matches the login you initiated. Use the resulting OTP in that same terminal. A terminated authentication transaction cannot be resumed by reusing an older code in this implementation. Domestic Iranian mobile numbers (`09...`) and international notation (`+989...`) are normalized locally. No account registration is attempted; a successful OTP/password validation is still required.

## Native enrichment update

The V1 enrichment update added four tools. Sender names use an explicit bounded LoadUsers lookup for only sender IDs observed in the authorized group's returned messages; names may remain unknown when Bale refuses the lookup. Enrollment resolves group titles via a scoped batch lookup. New read-only tools: `bale_group_info`, `bale_read_pinned`, `bale_search_messages` (bounded local search), and `bale_group_activity` (bounded observed-sender counts). Media entries include non-secret metadata and captions, not download credentials. Additional SDK operations involving payments, arbitrary chats, contacts, account settings, member enumeration and group administration are deliberately not exposed. The extra RPCs and sender-name fallback need live verification.

## V1.1 — Experimental polls

Three new tools bring the Native catalog to 19 tools: `bale_poll_details` (aggregate counts), `bale_prepare_poll` and `bale_execute_poll`. Polls use the private Bale Poll RPCs rather than a text imitation. The private protocol is not stable; CreatePoll group-display behavior and the single/multiple mode mapping (0/1) are assumptions that require live testing. RPC acknowledgement is not proof of publication or a changed vote. No automatic retries. No voter names are returned, including public polls. Closing is restricted to polls observed as outgoing in the authorized group. Poll writes require separate local opt-in using `node server.mjs --enable-polls`, followed by `ENABLE POLLS`. Normal subsequent approval is mandatory; SWA does not authorize polls. To disable, use `--disable-polls` (disabling all sends also disables polls). Poll writes have NOT been tested on a live account.

Protocol reference: https://github.com/mtp1376/bale/blob/main/docs/API_FA.md (field layout and service names only; independent implementation on the pinned MIT BaleJS SDK).

## V1.1.1 — Group metadata resilience

Group info now decodes only relevant fields from GetFullGroup, tries the same approved group's SDK sentinel hash if needed, and falls back to LoadGroups, then approved dialog metadata. Responses identify `source`, `partial` and safe `diagnostics`. Unknown fields remain null; an explicit nonmembership or mismatched full-group response is rejected. This is a candidate fix for BALE_RPC_FAILED_GETFULLGROUP, not a confirmed live resolution. Run setup again before testing because the protobuf schema changed. Poll writes remain experimental and require explicit approval.

## V1.1.2 — Native poll publication candidate

The poll creation RPC was acknowledged live but no poll appeared in the group. The new flow sends the returned poll ID in a Messaging.SendMessage poll payload and verifies exact outgoing RID, owner, poll ID, question, options and wire mode in history. Writes are never automatically retried; uncertain delivery may leave a registered poll. The previous invisible poll is not automatically reused or resent. Six mocked regression tests and one SDK wire test added. Live publication, client rendering and poll mode semantics remain to be confirmed. Existing approvals and local poll opt-in are unchanged.

## V1.1.3 — Explicit SWA replies

The new `bale_reply_swa` tool accepts one explicit current human request starting with `SWA reply`, for an exact message in the already-enrolled group. Enable separately with `node server.mjs --enable-swa-replies`, then type `ENABLE SWA REPLIES` locally after enabling send and SWA. Disable with `--disable-swa-replies`; disabling send or SWA also disables SWA replies. The tool skips the application draft step, not host approvals. Host must verify command provenance; the server cannot authenticate a userCommand string itself. No autonomous replies, no blanket authorization, no poll/reaction bypass. Exact target verification, shared duplicate journal, 30-second write cooldown and no uncertain retry remain unchanged. Four new policy tests. Live testing pending.

## V1.1.4 — Punctuation-tolerant SWA commands

The shared anchored uppercase `SWA` regex accepts whitespace, comma, colon, semicolon, Persian punctuation and dashes. Dictated `SWA comma reply ...` is also recognized. Explicit reply verbs (reply, answer, respond, جواب, پاسخ) route to `bale_reply_swa`; plain sends continue to use `bale_send_swa`. Embedded or quoted authorization and empty commands are rejected. Local opt-ins, host permissions, exact group/target checks, shared rate limits and approval requirements for other writes remain unchanged. Two new regression tests; live deployment pending.

## V1.1.5 — Unified SWA prefix

Both SWA text tools use the same anchored standalone uppercase `SWA` regex, accepting whitespace or punctuation and optional dictated `comma`. There is no required second word. The trusted host selects send versus quoted reply based on the current human's actual requested action, resolves the exact target, and passes the current command verbatim. Prefix validation does not establish intent or authenticate human provenance by itself. Unclear commands must not trigger writes. Existing separate local opt-ins, host permissions, group/target verification, shared duplicate journal and rate limits remain in force; reactions and polls still require subsequent approval. Six SWA regression tests updated. Live deployment pending.

## V1.1.6 — SWA in any position

Standalone uppercase `SWA` is recognized at the beginning, middle or end of the current user's request for both text tools. Unicode token boundaries prevent matching inside words; quoted examples and code spans are excluded. The trusted host must still determine that SWA is explicitly being used as authorization, not merely discussed or negated, and resolve the intended action and exact target. Local permissions, host confirmations, duplicate prevention, rate limits and approval for poll/reaction writes are unchanged. Two new regression tests. Live deployment pending.

## V2.0 Alpha 1 — Local incoming-message events

Development branch `v2-alpha1-events`. Existing 20 tools retained; adds `bale_event_status` and `bale_recent_events`. Opt in locally with `node server.mjs --enable-event-monitor`, type `ENABLE EVENT MONITOR`, then start the normal runtime. The SDK's native update listener filters to the enrolled group, ignores self/old updates, checks exact message references in group history and buffers up to 100 verified incoming text events in memory for 15 minutes. No automatic replies, outbound callbacks, new credentials, or persistent message storage. `bale_close` stops the monitor until restart; disable persistently with `--disable-event-monitor` while stopped. No replay or guaranteed delivery; reconnect gaps and dropped events are possible. Event schema follows the official MCP Events documentation; actual authenticated Streamable HTTP, subscriptions, verified HTTPS callbacks and durable delivery are deferred to later alpha versions. Seven new unit tests. Inform group participants before enabling automated AI processing.

## V2.0 Alpha 2 — Authenticated local Streamable HTTP

Branch `v2-alpha2-http`. All 22 tools and the Alpha 1 event monitor remain intact. Default stdio is unchanged. With the normal tunnel stopped, run `node server.mjs --init-http-token` once, then `node server.mjs --http`. A 256-bit bearer token is stored in the local state directory, never printed. Endpoint is `http://127.0.0.1:18082/mcp`, with stateless JSON responses, per-request SDK server/transport, fixed loopback binding, Host validation, Origin rejection, bounded request body/concurrency, and exact token comparison. All existing write policy and host provenance requirements still apply; the token is not proof of human authorization. Use a second terminal as the same user to run `node http-smoke.mjs`. Stop the HTTP process with Ctrl+C before starting the existing stdio tunnel. Do not expose the port publicly or copy tokens into chat. HTTP mode and stdio mode are mutually exclusive because of the state lock. Altare's simulated account isolation is not a security boundary. Production OAuth/TLS, tunnel authentication forwarding and official Events subscription/webhook support are not implemented. SDK version remains pinned; protocol compatibility beyond that version is unverified. Three new tests, including a real local SDK integration test, require installed dependencies.

## V2.0 Alpha 3 — MCP Events webhooks (candidate)

Branch `v2-alpha3-webhooks`. HTTP initialize advertises `events`; authenticated `events/list`, `events/subscribe`, and `events/unsubscribe` implement the documented Streamable HTTP event lifecycle. Local monitor opt-in is required. Actual webhook delivery is off until `node server.mjs --enable-event-webhooks` is run while stopped, with an independently verified exact trusted callback hostname and the local confirmation phrase. Never guess a callback domain or allow arbitrary hosts. The server verifies HTTPS challenges, pins validated public IPv4 DNS answers while preserving TLS hostname verification, rejects redirects, signs exact bytes with Standard Webhooks HMAC, persists expiring subscriptions in the private state file, binds to account/group/bearer identity, supports bounded retries and secret rotation, and rechecks access before delivery. No replay or durable message queue; queued events are memory-only. Max three subscriptions, 100 deliveries, 24-hour expiry, three attempts; IPv6-only receivers unsupported. `--disable-event-webhooks` removes subscriptions. No automatic replies or bypass of host approval. Run `node events-smoke.mjs` in a second terminal after starting HTTP mode. Seven new unit tests with mocked callback transport, plus live discovery smoke; real OpenAI callback, tunnel forwarding/auth configuration and task triggering remain unverified. Keep bearer and signing keys private; Altare simulated user isolation is not a real security boundary. Inform participants before enabling outbound AI processing.

## V2.0 Beta 1 — private tunnel integration candidate

See [Beta runbook](BETA.md). Adds the HTTP tunnel launcher and safe callback-host diagnostics; all 22 tools remain. Two new tests. Live ChatGPT task creation, callback delivery and account eligibility remain unverified. Automatic replies are disabled.
