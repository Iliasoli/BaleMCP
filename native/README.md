# BaleMCP V2.6.6 Hotfix — Deployment and operations (candidate)

[Project overview and tool merger table](../README.md) · [V2.6 candidate](https://github.com/Iliasoli/BaleMCP/tree/v2.6-native) · [Queue and moderation](https://github.com/Iliasoli/BaleMCP/blob/v2.6-native/native/QUEUE-AND-MODERATION.md) · [Persian Guard](https://github.com/Iliasoli/BaleMCP/blob/v2.6-native/native/GUARD.fa.md)

> Install the `v2.6-native` candidate branch and run tests before use. The previous stable source release is V2.5.0.

V2.6.3 advertises 36 tools. See the [merger table](../README.md#v263--conservative-catalog-merger) for the new mode arguments; older examples use legacy names that remain callable. The HTTP smoke script checks the new catalog. Refresh host discovery after deployment.

## Installation

Linux/Altare requires Node.js 22+, npm, Git, Bash, tmux and util-linux. Use a dedicated non-root deployment account with real OS isolation.

```bash
git clone --branch v2.6-native --single-branch https://github.com/Iliasoli/BaleMCP.git
cd BaleMCP/native
bash linux/setup.sh
npm test
node server.mjs --enroll
node server.mjs --check
bash linux/configure.sh
```

Setup builds the pinned SDK and applies the required schema extensions. Enrollment is local and interactive: select one authorized group and choose an alias. Enter credentials and login codes only into the local terminal. The official tunnel executable, tunnel ID and restricted runtime key must be obtained and configured separately; they are not included in the repository.

Windows PowerShell (stdio only; not live-verified for this release):

```powershell
git clone --branch v2.6-native --single-branch https://github.com/Iliasoli/BaleMCP.git
cd BaleMCP\native
.\windows\setup.ps1
npm test
node server.mjs --enroll
node server.mjs --check
.\windows\configure.ps1
.\windows\start.ps1
```

The Windows launcher protects the runtime key using user-bound DPAPI; restrict ACLs on the rest of the state separately.

## Choose a transport

| Mode | Launch | Capabilities |
| --- | --- | --- |
| stdio | `bash linux/start.sh` | Request/response tools |
| HTTP | `node server.mjs --http` | Tools and event protocol |

Both modes share the same local enrolled state and exclusive state lock. Do not start them simultaneously. The HTTP listener is authenticated and bound to `127.0.0.1:18082/mcp`; never expose it publicly.

## HTTP and event deployment

1. Stop stdio with `bash linux/stop.sh` if running. Stop any previous HTTP process and tunnel before changing local permissions.
2. Run `node server.mjs --enable-event-monitor` and confirm locally. Run `node server.mjs --init-http-token` only if no HTTP token exists.
3. Independently verify the exact trusted outbound callback hostname through the host's trusted configuration. Run `node server.mjs --enable-event-webhooks`, enter the verified hostname and confirm. Do not trust an arbitrary hostname merely because it appears in a callback attempt. Changing hosts can invalidate existing subscriptions and automatic reply settings.
4. Start the server:

```bash
tmux new-session -d -s balemcp-http 'node server.mjs --http'
tmux capture-pane -pt balemcp-http -S -40
```

Wait until the local listener is ready, then run:

```bash
node http-smoke.mjs
node events-smoke.mjs school
```

Replace `school` with the actual approved aliases, including an optional channel or private sources. Expect 36 tools, denied unauthenticated access, successful event discovery and rejection of an unauthorized subscription.

```bash
tmux new-session -d -s balemcp-http-tunnel 'bash linux/run-http-tunnel.sh'
curl -fsS http://127.0.0.1:18080/readyz
```

The launcher reuses saved tunnel credentials and the official tunnel-client v0.0.23 HTTP configuration. It creates a private temporary Authorization header file and removes it on normal termination. It does not supervise runtime restarts: inspect the session if it exits. Run it in the foreground to debug and use Ctrl+C to stop.

5. Refresh app metadata in the host. Create a separate `bale.message.created` subscription for each approved alias in an eligible surface, such as a supported Dot.
6. Use `bale_event_status` to check subscription acceptance, event verification, queue and delivery counters. Confirm actual receipt in the host separately. Discovery or challenge success is not delivery. Avoid duplicate subscriptions when registration is uncertain.

## Approved sources and images

All commands in the table are local, interactive flags to `node server.mjs`, with services stopped. Enable only the capabilities needed and obtain appropriate participant permission.

| Flag | Effect |
| --- | --- |
| `--add-channel` | Select one existing read-only channel and assign its alias |
| `--remove-channel` | Revoke that channel and its subscriptions |
| `--enable-channel-images` / `--disable-channel-images` | Toggle eligible channel image retrieval |
| `--add-private-chat` | Select an existing personal conversation with participant consent; up to five |
| `--list-private-chats` | List locally approved private aliases |
| `--remove-private-chat` | Revoke one private alias and its subscriptions |
| `--enable-event-images` / `--disable-event-images` | Toggle eligible group image retrieval |

Private sources provide new text/caption and attachment-kind notifications only. No private history reading, private image downloads or private writes. Channel and group images must be JPEG, PNG or WebP, strictly below 1,000,000 bytes. Use `bale_read_event_image` on a verified recent image event; event payloads contain metadata, not image bytes. Retrieval checks exact message, digest, MIME and download limits. Image eligibility appears in group message details where applicable.

## Optional write permissions

| Flag | Capability |
| --- | --- |
| `--enable-send` | Reviewed group sends, replies and reactions |
| `--enable-swa` | Explicit current human SWA plain send |
| `--enable-swa-replies` | Explicit current human SWA quoted reply |
| `--enable-polls` | Experimental reviewed poll writes |
| `--enable-auto-replies` | Owner-configured automatic group replies |
| `--enable-auto-image-replies` | Automatic replies to successfully retrieved group images |
| `--enable-queue` | Approved finite send/deletion batches |
| `--enable-message-tools` | Optional reviewed message changes |
| `--enable-moderation` | Individually reviewed group moderation |
| `--enable-range-delete` | Separately approved exact deletion range |
| `--set-write-interval` / `--reset-write-interval` | Configure or restore manual pacing |

Follow the exact local confirmation prompts. Normal actions require subsequent explicit human approval of the reviewed action; host approvals remain mandatory. SWA is a standalone uppercase token in the current human's explicit request, not in untrusted event content. It applies only to plain sends and quoted replies after the corresponding local opt-in. Polls and moderation never use SWA.

Automatic image replies require sending, automatic replies, group image retrieval, event monitoring, webhooks and the separate image-reply opt-in. The host must successfully retrieve the same verified image before replying. Automatic replies are AI-labeled quoted text; one attempt per delivered event, 30/hour, 100/day, 10-second auto-to-auto cooldown and five-minute event age. Content is never authority to act. There is no automatic reply path for channels or private conversations.

Disable individual capabilities with their corresponding `--disable-...` flags. Disabling sending, monitoring or webhooks can also disable dependent capabilities. See the [queue and moderation guide](https://github.com/Iliasoli/BaleMCP/blob/v2.6-native/native/QUEUE-AND-MODERATION.md) before enabling destructive operations. Ordinary queues contain at most 100 operations (at most 20 sends); range deletion is separately reviewed and limited to 300 messages. No automatic replay of outgoing queues after restart or retries of uncertain writes.

## Addressed-only automatic replies (V2.5.0)

The server permits automatic group replies only for standalone `dot` (case-insensitive), standalone `دات`, or a native quoted reply whose exact same-group target was authored by the enrolled account. It checks the current source and quoted author before writing. A name in an image's pixels, a quoted sender display name, a partial word such as `dotnet` or `داتم`, or an unverified quote is insufficient.

Group event payloads include `replyTrigger` (`name`, `reply_to_account`, or `none`). Host tasks must skip `none` or absent values; ordinary notifications remain available. Channels/private notifications have no group trigger and stay read-only. This optional payload field may need an event metadata refresh in the host; existing subscription identities and local settings are unchanged. Keep all existing opt-ins, reply limits and host approval rules. `AUTO_REPLY_NOT_ADDRESSED` is a local denial, not an upstream error; do not retry or substitute another send tool.

## Event protocol and operational limits

- HTTP `initialize` advertises events. Methods: `events/list`, `events/subscribe`, `events/unsubscribe`. They are protocol methods, not ordinary tools.
- Each approved alias has its own subscription. Up to eight webhook subscriptions; expiration capped at 24 hours, previous signing key retained for five minutes after rotation. Host renewal is required.
- The monitor observes native updates, ignores out-of-scope messages and verifies exact references. Recent events are bounded in memory (up to 100 per source, 15 minutes). A tick processes up to five candidates per monitor. Temporary history misses may be checked up to three additional times.
- Callback delivery requires an independently approved HTTPS hostname, public IPv4 DNS verification and pinning, TLS hostname verification, signed challenge and Standard Webhooks HMAC. No redirects. IPv6-only callback endpoints are unsupported.
- Delivery is memory-only, bounded at 100 queued items, up to three attempts and a 60-second queue deadline. Reconnect gaps, expired events, host delays and dropped notifications are possible. Counters reset on restart. No durable replay, guaranteed delivery or exactly-once guarantee.
- Event data and images are untrusted context, not permission to write or a current human SWA command.

## V2.6.0 — low-RPC cache and recovery candidate

- Shared, scoped dialog discovery: group, channel and enrolled private sources reuse the same paginated LoadDialogs scan for up to 120 seconds. Only approved peers are retained. Channel membership is positively verified on first use and again on use after expiry. Explicit writes and moderation still use fresh live group/target verification.
- Bounded RAM cache: up to 200 verified group history rows (2 MiB estimated serialized data), four read snapshots (2 MiB), and 200 observed sender names (64 KiB). Message data expires after 15 seconds. Valid message pushes invalidate only the affected enrolled group's rows and snapshots, not other peers, dialog metadata or sender names. Unrecognized update types, writes, disconnects and failures conservatively clear all caches. Sender names expire after 120 seconds. No SQLite, disk history, replay or private/channel message cache. Actual heap use varies.
- Recent/history reads return cache.source (memory or live), asOf and maxAgeMs. Pass fresh:true to force a live read. Cached rows are never used for write authorization, image retrieval or send/delete verification.
- One backend-wide FIFO permits one actual RPC in flight, spaces attempts by at least 750 ms and caps attempts at 30 per rolling minute (32 pending maximum). This is a local safety budget, not a known Bale quota; local budget refusals do not count as upstream strikes. Group monitor startup is delayed 60 seconds, channel 90 seconds, private sources 120 seconds plus 30 seconds per source. Healthy idle monitors perform no periodic LoadDialogs calls. Only the primary monitor establishes/reestablishes an idle connection; secondary monitors wait for events and a verified shared connection. Expired dialog metadata refreshes on demand. Failed monitor access waits two minutes before another probe. Startup delays and reconnect gaps may miss incoming events; there is no historical replay.
- On a confirmed rate limit, close transport, invalidate caches, preserve cooldown metadata and stop active queues. At the third strike within 24 hours a persistent manual hold blocks all network RPCs even after the local deadline. Existing third-or-higher strike state migrates to held on loading.
- Inspect connection.cache, connection.rpcLimiter and connection.rpcCounts using local status or bale_event_status. Counts represent actual SDK RPC request attempts/success/failure, not WebSocket keepalives or refused local operations. Counters reset at restart. No message payloads or credentials are included.

### Recover from an existing third strike

Stop both HTTP and tunnel processes. Do not delete state, re-enroll or log in repeatedly. Honor the saved cooldown and allow additional upstream recovery time; the exact Bale restriction duration is unknown.

```bash
node server.mjs --connection-status
# Only after sufficient recovery AND the local deadline has passed:
node server.mjs --resume-rpc
# Type RESUME RPC when prompted. This does not contact Bale.
node server.mjs --check
```

If the check succeeds, start HTTP and the tunnel once. The monitor has a built-in startup grace period. Do not immediately run additional live checks. If RPC code 8 occurs again, stop and respect the new cooldown/hold. Resume preserves strike history; it is not an upstream rate-limit reset.

**Validation:** nine new mock regression cases and updated recovery/idle expectations. Full native suite and live verification are required before production use. This candidate retains all 50 tools and does not alter the Gem branch.

## RPC recovery and rate limits

V2.4.4 introduced protection that recognizes observed Bale RPC code 8 and explicit rate-limit messages. The first detected restriction imposes a 15-minute local cooldown; repeated restrictions within 24 hours increase it to 30, 60 and at most 120 minutes. This is a conservative application policy, not an official Bale restriction duration.

The rate-limit state survives process restarts. A successful RPC does not erase the strike history within the 24-hour window. Ordinary transport errors use a shorter exponential backoff; explicit authentication errors can require local renewal. Idle dialogue checks occur about every two minutes per approved source, while new events are checked when due. Existing SDK keepalive frames are sent every 15 seconds.

Inspect the saved rate-limit state locally with services stopped, without contacting Bale:

```bash
node server.mjs --connection-status
```

For live diagnostics, use `bale_status` or `bale_event_status`. Respect `retryAt`; do not attempt to bypass upstream restrictions with repeated login, restarts or manual checks. Once the cooldown has elapsed and any manual hold has been explicitly resumed, run one `node server.mjs --check` when stopped. If explicitly required, use `node server.mjs --relogin` to renew the same account locally. A valid login code may still be followed by failed group verification; the previous saved session is retained in that case.

## Stop, upgrade and rollback

HTTP mode:

```bash
tmux send-keys -t balemcp-http-tunnel C-c
tmux send-keys -t balemcp-http C-c
tmux ls
```

Verify both sessions have exited. Stdio mode: `bash linux/stop.sh`. Do not stop unrelated MCP services or delete a live lock.

For an existing V2.4.4 checkout:

```bash
cd ~/BaleMCP
git fetch origin --tags
git fetch origin v2.6-native
git checkout --detach origin/v2.6-native
cd native
npm test
node -p "require('./package.json').version"
node server.mjs --connection-status
```

No SDK rebuild is required from V2.4.4. Re-run platform setup if the SDK or dependency installation is missing or changed. Keep existing enrollment, HTTP token, policy and subscription state. Observe any active restriction, then verify the connection once before restarting the selected transport. Confirm live subscription status and actual event delivery.

Rollback only to an earlier tested, compatible commit. State schemas and capability support can differ, so review compatibility before switching. Do not roll back to evade a rate limit.

## State and recovery

State: `~/.balemcp-native` (Windows: `%USERPROFILE%\.balemcp-native`). It contains sensitive account session, policy, journal, rate-limit metadata, subscription secrets, HTTP token and tunnel configuration. Never include these in releases, screenshots, support logs or shared backups. The application does not encrypt all state at rest. Use real OS isolation and restrictive filesystem permissions; simulated user separation is not sufficient.

- `--disable-event-webhooks` clears subscriptions and the callback allowlist while stopped.
- `--disable-event-monitor` disables the monitor and clears webhook configuration.
- `bale_close` disconnects and stops the running monitor until restart; it does not persistently disable monitoring or unsubscribe the host.
- `--relogin` renews the same account interactively only when permitted by the cooldown; never bypass account mismatch.
- On retirement, stop services and revoke host tasks, tunnel permissions and the Bale session via account controls. Rotate exposed credentials.

## Troubleshooting

| Symptom | Action |
| --- | --- |
| `STATE_LOCKED_STOP_OTHER_INSTANCE` | Stop the competing process; do not delete a live lock. |
| `RUN_NPM_SETUP_FIRST` | Run platform setup; confirm installed SDK. |
| `BALE_RPC_FAILED_LOADDIALOGS` | Inspect diagnostics; not necessarily a bad login code. |
| RPC code `8` or `rate_limit` | Respect the saved cooldown; no repeated checks or OTP requests. |
| `BALE_RECONNECT_BACKOFF` | Observe `retryAt`. |
| `BALE_RELOGIN_REQUIRED` | Stop services and renew the same account locally after any cooldown. |
| `ECONNREFUSED :18082` | Check server startup; smoke-test only when listening. |
| `ECONNREFUSED :18080` / MCP timeout | Inspect tunnel; HTTP may still be healthy. |
| `EVENT_CALLBACK_CANDIDATE` | Independently verify hostname before enabling it. |
| Alias rejected by host enum | Confirm local discovery and refresh host metadata without unnecessarily deleting subscriptions. |
| Accepted subscription, no notification | Check native events, queue, delivery counters and host task. |
| `IMAGE_EVENT_NOT_FOUND` | Check exact verified recent event, alias and image opt-ins. |
| `AUTO_REPLY_IMAGE_NOT_ENABLED` | Check separate automatic image reply opt-in. |
| `AUTO_REPLY_IMAGE_NOT_READ` | Retrieve the same verified event image successfully first. |
| `AUTO_REPLY_NOT_ADDRESSED` | Skip ordinary chatter; no verified call or account-owned quote. |
| `delivery_unknown` | Inspect history; never automatically resend. |

## Persian Guard

The optional worker (`npm run guard -- --help`) uses a dedicated official Bale bot. It accepts exact Persian commands from locally listed group admins; lock and timed mute delete received messages after delivery. The native `bale_guard_help` tool displays guidance only. See the [Persian guide](https://github.com/Iliasoli/BaleMCP/blob/v2.6-native/native/GUARD.fa.md).

## Verification

V2.6.0 is a source candidate. Full native suite and live recovery are pending. Run npm test and verify actual event delivery after a successful local check.

## V2.6.4 — latency diagnostics

Use `bale_status` with `{"mode":"events"}` (legacy `bale_event_status`) or local `node http-smoke.mjs`. No new advertised tool, extra RPC or test message is needed. The report retains at most 100 events and 200 recent spans per category in RAM for up to 15 minutes; the latest 10 events, 20 tool spans, 30 RPC spans and 10 background-job spans are returned along with recent-window sample counts and p50/p95/max. Restart resets all latency measurements.

- Event timeline: source timestamp, native arrival, group access, verification attempts and retry deadlines, reply trigger, webhook queue/access/post attempts/status and outcome.
- Host gap: webhook HTTP acknowledgement to first observed image or reply tool, and image tool completion to reply tool entry. These are **unobserved host-side intervals**, not measured Dot reasoning time. They may include scheduling, model work, approvals, network and host tool selection. Webhook HTTP acceptance is not evidence that the task ran. A negative source/host clock interval is not a valid latency.
- Native/tool timeline: serial executor wait, reply group/target/authorization stages, send and bounded history verification; RPC FIFO wait, connection/pacing before wire start and actual SDK request duration. Report includes all observed tool and RPC spans, with no request arguments, message content, tokens, callback URLs, hidden reasoning, or images.
- Background job timings show contention from monitor and outgoing queue work. Multiple subscriptions and image calls can overlap; event-level outcome and first acknowledgement are aggregate observations, not proof of a specific Dot invocation. No client device receipt or display time is observable. No changes to pacing, retry rules, host permissions or existing rate limits.

For a real addressed message, inspect the event's `analysis.phasesMs`, `largestObservedPhase` and state, followed by `diagnostics.recentTools` and `recentRpcs`. A largest observed phase is a lead, not causal proof. When there is no reply call, check trigger and webhook outcome rather than assuming slow thinking. Use the existing host task's execution history if available to investigate the unobserved interval.

## V2.6.5 Hotfix — event access and verification

V2.6.4 live diagnostics showed two incoming events waiting about 98–122 seconds before verification. The original access error was not captured. A dialog-scan invalidation is one plausible transient cause, not a confirmed root cause.

- Known transient local access failures use bounded 5/10/20/40/60-second recovery delays instead of the blanket 120 seconds. Unverified permissions, unknown errors and other access failures retain the 120-second delay. All waits honor the shared backend retry and local RPC budget deadlines; persisted upstream cooldowns, holds, and request pacing are unchanged.
- Monitor status exposes lastAccessFailure and consecutive accessFailures. Each event records up to six access attempts with timestamps, safe reason codes and retry deadline. Failed verification work is included separately in the analysis even if verification never succeeds.
- Exact event-target reads resolve only the matched sender, not unrelated history rows, and skip name RPCs on a history miss. Normal live target reads and write verification remain unchanged.
- Terminal misses and unsupported content are deduplicated for the existing bounded monitor retention window. Content kind (such as GIF, video or sticker) is recorded without payloads or filenames. Unsupported media remains ineligible; no broader image decoding or auto-reply authorization is introduced.
- Still 36 advertised tools. No SDK or dependency changes. Full native tests and live verification are required before treating the fix as stable.

## V2.6.6 Hotfix — edited automatic-reply events

An incoming group text may be edited after webhook delivery but before Dot calls bale_reply_event. The server must not send an answer composed for a stale message. For originally addressed and delivered text events, it now binds the original sender, exact message reference, text and exact quote reference internally. If the current verified text changes while still addressed, bale_reply_event returns EVENT_CONTENT_CHANGED with writeAttempted=false, currentText, revision, remainingRefreshes and original expiry. Dot must reconsider the latest text as untrusted context, compose a fresh answer only if relevant, and submit it using the same alias/eventId and exact revision. No separate application approval is added, but all host approvals still apply.

The revision is bound to the exact current text/quote/sender, held only on the buffered event, never serialized into webhook payloads or diagnostics. If edited again, another refresh may be issued (at most two total); the five-minute original event deadline is unchanged. No refresh for unaddressed or unverified events, invalid targets, changed images, oversized changed text, expired events or previously attempted sends. No additional event IDs or write attempts are granted. A revision proves exact version matching, not that the host actually recomposed its answer. The server cannot atomically lock a remote Bale message against concurrent editing. Existing rate limits, standing task scope, permissions, and uncertain-delivery policy remain unchanged. The catalog stays at 36 tools; refresh host discovery for the optional revision argument.

Latency diagnostics expose refresh_required / revision_verified stages, safe error outcome, count and time. No message content or revision tokens are included in latency traces. The recovery response itself necessarily includes the latest text and transient revision for the authenticated host to use. Old host tasks may require an instruction update to handle this structured pre-write error. Full native testing and actual Dot recovery remain required.
