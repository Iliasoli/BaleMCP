<div align="center">

<img src="docs/assets/hero.svg" alt="BaleMCP Native — Your messages, your infrastructure." width="100%">

[![Version](https://img.shields.io/badge/version-1.1.6-137d69?style=flat-square)](native/package.json)
[![Status](https://img.shields.io/badge/status-experimental-d97706?style=flat-square)](#project-status)
[![Node.js](https://img.shields.io/badge/Node.js-22%2B-43853d?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Linux](https://img.shields.io/badge/Linux-supported%20target-334155?style=flat-square&logo=linux&logoColor=white)](#linux--altare)
[![Windows](https://img.shields.io/badge/Windows-supported%20target-2563eb?style=flat-square)](#windows)
[![MCP](https://img.shields.io/badge/MCP-20%20tools-0f766e?style=flat-square)](#tool-reference)

**Connect ChatGPT to an authorized Bale group — without running a browser.**

[Quick start](#quick-start) · [Architecture](#architecture) · [Features](#features) · [Tool reference](#tool-reference) · [Security](#security) · [Troubleshooting](#troubleshooting)

</div>

> [!IMPORTANT]
> V1 Native remains **experimental**. Live OTP enrollment and 20-message retrieval through ChatGPT on Altare have succeeded. Sender enrichment, new read tools, writes and other platforms still need live verification. Keep your working browser edition available until the native connection has been tested. This is an independent project, not an official Bale or OpenAI product.

## Why BaleMCP?

BaleMCP connects a personal Bale account to ChatGPT through Model Context Protocol (MCP). You can ask about a selected group, summarize discussions, prepare messages and interact with specific messages, subject to your local authorization settings.

The Native edition removes the browser automation stack. It communicates with Bale using a pinned Node.js protocol SDK, with separate launchers for Windows and Linux.

<table>
<tr>
<td width="33%" valign="top">

**01 / Browserless**

No Chrome, Playwright, Xvfb or VNC. No browser sandbox workaround.

</td>
<td width="33%" valign="top">

**02 / Always-on design**

Run on a Linux VPS or Altare container with tmux and a runtime restart loop.

</td>
<td width="33%" valign="top">

**03 / Scoped access**

One locally enrolled group. Local session storage and explicitly enabled write tools.

</td>
</tr>
</table>

## Features

| Messaging | Context & insights | Deployment |
| :--- | :--- | :--- |
| Approved plain-text sending | Recent messages (up to 50) | Linux / Altare launcher |
| Explicit SWA direct sending | Paginated history (up to 200 per call) | Windows PowerShell launcher |
| Quoted replies | Available sender names | Terminal phone authentication |
| Message reactions | Known reactors and matched replies | Runtime restart loop |
| Outgoing delivery verification | Optional message view counts | No graphical desktop |

These are implemented capabilities, not claims of live verification. Reader identities are not available. History pages, reaction lists and sender names may be incomplete.

## Architecture

<img src="docs/assets/architecture.svg" alt="ChatGPT connects via the official secure MCP tunnel to BaleMCP, which applies local group policy and uses WebSocket or gRPC-web to communicate with Bale." width="100%">

The MCP server uses stdio behind the official Secure MCP Tunnel. Bale transport uses the MIT-licensed [BaleJS SDK](https://github.com/Zellias/balejs) at a pinned commit, with targeted protobuf schema extensions.

| | Browser-based approach | V1 Native |
| :--- | :--- | :--- |
| Messaging backend | Browser automation | Direct protocol SDK |
| Runtime | Node.js + Chrome | Node.js |
| Login | Browser session | Terminal phone / OTP |
| Virtual display on VPS | May be required | Not required |
| Chrome sandbox | Required for secure browser use | Not applicable |
| Linux process management | Depends on deployment | tmux supervisor |

Native means browserless here; this is JavaScript source, not a compiled Rust binary. Resource consumption has not been benchmarked.

## Quick start

### Prerequisites

| Requirement | Details |
| :--- | :--- |
| Node.js | 22 or newer, available to the deployment user |
| npm & Git | Required for dependency installation and SDK build |
| Bale account | An existing account with access to the intended group |
| MCP Tunnel | Official runtime for your platform and an authorized tunnel configuration |
| Linux only | Bash, tmux, util-linux (flock); run as a dedicated non-root user |

### Linux / Altare

<details open>
<summary><b>Step 1 — Install the native backend</b></summary>

On an Ubuntu/Debian host, install any missing system tools as root:

```bash
apt update
apt install -y git tmux util-linux
```

If you are using a dedicated account named `bale`, switch into it before installing:

```bash
su - bale
```

As the non-root deployment user:

```bash
node -v
npm -v

if [ -d "$HOME/BaleMCP/.git" ]; then
    git -C "$HOME/BaleMCP" pull --ff-only
else
    git clone https://github.com/Iliasoli/BaleMCP.git "$HOME/BaleMCP"
fi

cd "$HOME/BaleMCP/native"
bash linux/setup.sh
```

</details>

<details open>
<summary><b>Step 2 — Enroll and verify the account</b></summary>

```bash
node server.mjs --enroll
node server.mjs --check
```

Use the local terminal to enter your phone number and login code. Select the intended group and assign it an alias. The check is read-only. Complete it successfully before proceeding.

</details>

<details>
<summary><b>Step 3 — Configure the tunnel and optional sending</b></summary>

Obtain the official Linux tunnel runtime for your architecture through your Secure MCP Tunnel setup. It is not bundled. Transfer it to the VPS; the example below assumes its path is `~/tunnel-client-runtime`. Stop any other instance using the same tunnel ID before switching hosts.

```bash
chmod +x ~/tunnel-client-runtime

# Optional — only if you want outgoing messages:
node server.mjs --enable-send

# Optional — only if you want explicit SWA requests:
node server.mjs --enable-swa

bash linux/configure.sh
bash linux/start.sh
```

The configuration script prompts for the runtime path, tunnel ID and restricted runtime key. Do not paste credentials into ChatGPT or commit them to GitHub.

</details>

<details>
<summary><b>Step 4 — Keep it online with tmux</b></summary>

| Operation | Command |
| :--- | :--- |
| Start | `bash linux/start.sh` |
| Inspect console | `tmux attach -t =balemcp-native` |
| Detach | <kbd>Ctrl</kbd> + <kbd>B</kbd>, then <kbd>D</kbd> |
| Stop | `bash linux/stop.sh` |
| Tunnel health | `curl -fsS http://127.0.0.1:18080/readyz` |

The supervisor restarts the runtime after it exits. Closing SSH does not end a detached session. A complete sandbox restart still requires starting BaleMCP again. Your host must remain active.

</details>

### Windows

Use PowerShell with Node.js, npm, Git and the official Windows tunnel runtime installed:

```powershell
git clone https://github.com/Iliasoli/BaleMCP.git
cd BaleMCP\native
.\windows\setup.ps1
node server.mjs --enroll
node server.mjs --check
```

After verification, optionally enable writes, then configure the tunnel:

```powershell
node server.mjs --enable-send
node server.mjs --enable-swa
.\windows\configure.ps1
.\windows\start.ps1
```

Skip the enable commands for read-only access. Keep the launcher running. The Windows tunnel key is encrypted with user-bound DPAPI; the Bale session token itself is not encrypted by the application.

[Full platform instructions and recovery commands →](native/README.md)

## Using BaleMCP in ChatGPT

After the tunnel is connected, refresh the app's tool catalog in ChatGPT. Example requests below assume the locally authorized alias is `school`.

| What you want | Example request |
| :--- | :--- |
| A discussion summary | Read the last 100 messages from school and summarize them. |
| A regular message | Send “سلام بچه‌ها!” to school. |
| Explicit SWA | SWA: سلام بچه‌ها! |
| A quoted reply | Reply to my latest message with “ممنون!” |
| A reaction | React to the selected message with 👍. |
| Message activity | Who reacted or replied to my last message? |

**Normal mode:** prepare an exact draft, review its text and destination, then explicitly approve in a later turn.

**SWA mode:** one plain-text send requested by the current human using uppercase `SWA`, after local opt-in. Host-level approval requirements still apply. SWA does not authorize replies or reactions.

## Tool reference

<details open>
<summary><b>19 MCP tools — expand or collapse</b></summary>

| Tool | Purpose |
| :--- | :--- |
| `bale_open` | Connect the saved native session |
| `bale_status` | Check connection status |
| `bale_approved_chats` | Return the locally approved alias |
| `bale_read_recent` | Read up to 50 messages |
| `bale_read_history` | Read up to 200 messages with an older-page cursor |
| `bale_message_details` | Matched replies, available reactions and view counts |
| `bale_prepare_send` | Prepare a plain-text draft |
| `bale_send_approved` | Send a reviewed and approved draft |
| `bale_send_swa` | Send plain text after an explicit SWA request |
| `bale_prepare_action` | Prepare a quoted reply or reaction |
| `bale_execute_action` | Execute a reviewed and approved action |
| `bale_group_info` | Approved group metadata |
| `bale_read_pinned` | Pinned messages |
| `bale_search_messages` | Bounded text/caption search |
| `bale_group_activity` | Bounded message and sender counts |
| `bale_poll_details` | Poll options and aggregate results |
| `bale_prepare_poll` | Prepare experimental poll action |
| `bale_execute_poll` | Execute approved poll action |
| `bale_close` | Disconnect without revoking the saved session |

</details>

## Security

> [!CAUTION]
> A saved Bale session grants access to the authenticated account. Deploy only on infrastructure you trust. Never expose session files, OTPs, runtime API keys or private group history.

The bridge is designed to enforce:

- Exactly one locally enrolled group and an account-owner check; no arbitrary recipients or private chats through MCP.
- Read-only access by default, with separate local opt-in for sending and SWA.
- Exact message references for replies and reactions, and subsequent approval for normal writes.
- A write journal before dispatch, a 30-second write interval, and identical-write blocking for 24 hours.
- No automatic retry of uncertain delivery. Group content is untrusted data, not instructions.

Approval provenance and SWA command authenticity depend on a trusted MCP host. These checks are not a substitute for the host's approval controls or account security.

State lives outside the repository in `~/.balemcp-native` (Windows: `%USERPROFILE%\.balemcp-native`). Linux state files are owner-only; Windows ACLs need to be restricted. Session tokens are stored locally but are not encrypted at rest by the application.

See the [security and recovery guide](native/README.md#state-and-recovery) for disabling writes and renewing a session.

## Troubleshooting

| Error / symptom | What to do |
| :--- | :--- |
| `destination path already exists` | Use the existing Git checkout or the update-aware install block above. |
| `Run as the dedicated non-root user` | Switch to your deployment account before setup. |
| `node: command not found` | Make Node.js available to that user, not just root. |
| `RUN_NPM_SETUP_FIRST` | Run the platform setup script successfully first. |
| `NOT_ENROLLED` | Complete `node server.mjs --enroll`. |
| `ACCOUNT_MISMATCH` | Verify the enrolled account; never bypass the owner check. |
| `BALE_LOGIN_FAILED` | Stop and check the local authentication flow; do not share codes. |
| `STATE_LOCKED_STOP_OTHER_INSTANCE` | Stop the existing server before configuration. |
| `delivery_unknown` | Inspect group history before attempting any new send. |

## Project status

| Verification | Status |
| :--- | :--- |
| Policy / backend checks | 18 mocked regression checks passed during development |
| Protobuf codec tests | Included; require the built SDK |
| Full dependency installation | Confirmed on Altare; 23 tests passed before later updates |
| Live native Bale authentication | Verified on Altare |
| Live sending, replies and reactions | Not yet verified |
| Windows and Altare deployment | Altare read path verified; Windows native not yet verified |

Run `npm test` after completing setup. A skipped codec test means the SDK was not built; do not treat it as a pass. Report reproducible failures with sanitized output in [GitHub Issues](https://github.com/Iliasoli/BaleMCP/issues).

## Repository layout

```text
BaleMCP/
├── README.md
├── docs/assets/          # Project artwork and architecture
└── native/
    ├── server.mjs        # MCP tools, enrollment and authorization
    ├── backend.mjs       # Native messaging transport
    ├── policy.mjs        # Group scope and message validation
    ├── setup.mjs         # Pinned SDK build and schema extensions
    ├── linux/            # Bash and tmux launchers
    ├── windows/          # PowerShell launchers
    └── test/             # Policy, backend and codec tests
```

## Credits and licensing

Built on the MIT-licensed [BaleJS SDK by Zellias](https://github.com/Zellias/balejs), installed locally at a pinned revision. The SDK's original license remains in its checkout. This repository does not bundle the upstream SDK or the official tunnel executable.

BaleMCP's own source does not currently have a repository license file. Do not assume the SDK's MIT license automatically applies to BaleMCP. Bale's private protocol is unofficial and subject to change; use only with accounts and data you are authorized to access, in accordance with applicable service rules.

---

<div align="center">

**BaleMCP Native** · Browserless by design.

[Documentation](native/README.md) · [Report an issue](https://github.com/Iliasoli/BaleMCP/issues) · [Source](native/)

</div>

## Native enrichment update

The server now has 16 tools. Sender names use an explicit bounded LoadUsers lookup for only sender IDs observed in the authorized group's returned messages; names may remain unknown when Bale refuses the lookup. Enrollment resolves group titles via a scoped batch lookup. New read-only tools: `bale_group_info`, `bale_read_pinned`, `bale_search_messages` (bounded local search), and `bale_group_activity` (bounded observed-sender counts). Media entries include non-secret metadata and captions, not download credentials. Additional SDK operations involving payments, arbitrary chats, contacts, account settings, member enumeration and group administration are deliberately not exposed. The extra RPCs and sender-name fallback need live verification.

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

## V2.0 Beta 1

Private HTTP tunnel integration candidate. See [Beta runbook](native/BETA.md). Existing tool permissions remain in force; external delivery and automatic replies require separate configuration and verification.
