# V2.6.0 Native — low-RPC memory cache and manual recovery candidate

- Shared, scoped dialog discovery: group, channel and enrolled private sources reuse the same paginated LoadDialogs scan for up to 120 seconds. Only approved peers are retained. Channel membership is positively verified on first use and again on use after expiry. Explicit writes and moderation still use fresh live group/target verification.
- Bounded RAM cache: up to 200 verified group history rows (2 MiB estimated serialized data), four read snapshots (2 MiB), and 200 observed sender names (64 KiB). Message data expires after 15 seconds. Valid message pushes invalidate only the affected enrolled group's rows and snapshots, not other peers, dialog metadata or sender names. Unrecognized update types, writes, disconnects and failures conservatively clear all caches. Sender names expire after 120 seconds. No SQLite, disk history, replay or private/channel message cache. Actual heap use varies.
- Recent/history reads return cache.source (memory or live), asOf and maxAgeMs. Pass fresh:true to force a live read. Cached rows are never used for write authorization, image retrieval or send/delete verification.
- One backend-wide FIFO permits one actual RPC in flight, spaces attempts by at least 750 ms and caps attempts at 30 per rolling minute (32 pending maximum). This is a local safety budget, not a known Bale quota; local budget refusals do not count as upstream strikes. Group monitor startup is delayed 60 seconds, channel 90 seconds, private sources 120 seconds plus 30 seconds per source. Healthy idle monitors perform no periodic LoadDialogs calls. Only the primary monitor establishes/reestablishes an idle connection; secondary monitors wait for events and a verified shared connection. Expired dialog metadata refreshes on demand. Failed monitor access waits two minutes before another probe. Startup delays and reconnect gaps may miss incoming events; there is no historical replay.
- On a confirmed rate limit, close transport, invalidate caches, preserve cooldown metadata and stop active queues. At the third strike within 24 hours a persistent manual hold blocks all network RPCs even after the local deadline. Existing third-or-higher strike state migrates to held on loading.
- Inspect connection.cache, connection.rpcLimiter and connection.rpcCounts using local status or bale_event_status. Counts represent actual SDK RPC request attempts/success/failure, not WebSocket keepalives or refused local operations. Counters reset at restart. No message payloads or credentials are included.


Full native regression and live recovery remain pending. See the deployment guide for manual hold recovery.

# V2.5.0 Native — addressed-only group replies

Automatic replies require standalone `dot`/`دات` in incoming text or an eligible image caption, or an exact verified quote of the enrolled account's same-group message. All existing group notifications remain available; the optional `replyTrigger` field helps host tasks skip ordinary chatter. Channels and private sources remain read-only. Existing rate limits, image retrieval checks and opt-ins remain. Nine regression cases added; final full suite and live reply delivery require validation. Refresh host event metadata if needed.

---

# V2.4.4 Native — RPC and rate-limit hotfix

Recognize confirmed RPC code 8, persist rate-limit metadata across local restarts and diagnostics, respect escalating 15–120 minute cooldowns, reduce idle dialogue checks to two minutes, and expose safe numeric RPC diagnostics. Six regression cases added. No permissions expanded or writes retried. Regular GitHub release; full suite and live recovery not verified here.

---

# V2.4.3 Native — connection recovery

Shared exponential backoff; preserve socket for ordinary RPC rejection; reconnect for transport failures; sanitized health and explicit authentication diagnostics. Bounded exact observed-event verification retries, no write retries. Nine new regression cases. Full suite and live recovery not verified here.

---

# V2.4.2 Native — automatic group image replies

Separate local opt-in, exact successfully retrieved image digest and current source verification. Existing reply budgets, host approvals, AI labeling and read-only channel/private scopes preserved. Three new regression cases. Full suite and live image replies not verified.

---

# V2.4.1 Native — image verification hotfix

Exact signed/unsigned file ID normalization and content-free eligibility diagnostics. No replay or scope changes. Four new regression cases. Final suite and live download require verification.

---

# V2.4.0 Native — scoped private conversation notifications

Up to five individually opted-in existing personal dialogs. Separate read-only event monitors and subscriptions, exact peer/sender verification, bounded new incoming text/caption notifications, no private writes, images or replay. Original group/channel settings preserved. Host schema refresh and live verification required. Six new tests; final suite not run here.

---

# V2.3.5 Native — channel images and event diagnostics

Independent local channel-image permission; anonymous channel posts supported; exact event and source checks; actual MCP image content under 1 MB. Event schema smoke verifies both aliases; status distinguishes callback capability from an active per-alias subscription. Group subscription identity and writes unchanged. Host discovery refresh may still be necessary; final suite and live delivery not verified.

---

# V2.3.4 Native — read-only channel events

One separately enrolled read-only channel; alias-isolated webhook subscriptions, native update verification, text/caption and attachment-kind notifications. Group writes, image support and experimental missing-member fallback retained. No channel sends or auto replies. Requires SDK setup if upgrading from before 2.3.3 beta. Live channel and Dot event tests pending.

---

# V2.3.3-beta.1 Native — alternate scoped member lookup

Experimental fallback for malformed partial rosters. Exact UID and role verification remain required. Rebuild pinned SDK and test. All 50 tools and opt-in image support retained. Live fallback unverified.

---

# V2.3.2 Native — incoming image support (experimental)

50 tools; optional image metadata events and bounded MCP image retrieval. Text automatic replies unchanged; no automatic replies to image events. Live file downloads and Dot vision not verified. Regression suite must be run on Altare.

---

# V2.3.1 Native (roster hotfix)

Continue valid member pagination after malformed records, report `invalidRecords`, retain partial coverage and explicit target-role checks. Four regression cases added. No live writes made; validate the full suite before deployment.

---

# V2.3.0 Native (release candidate)

Integrates the 2.2 Ultimate Native release and Beta 6 sender-based native mentions, source snapshot checks, and Persian Guard reply/ID/alias mentions. All 49 registered tools are documented in the root README. No approval or local permission checks are removed. PR #1 reports 152 tests passing before this merge; the final candidate needs regression and live validation. Source-only; no private state or runtime credentials.

---

# V2.2.0 Ultimate Native (experimental prerelease)

Consolidates all V2.2 Betas 1–5 including the three commits on `codex/queue-controls`. 49 scoped tools; optional approved batch queue and individual member removal, queue scheduling/pause/resume and bulk own-message cleanup, message inspection/edit/delete/pin, explicitly approved frozen range cleanup, configurable eligible manual pacing, and separately configured Persian Guard using the official bot API. Automatic reply limits remain 10 seconds, 30/hour and 100/day. Existing enrollment and tunnel settings are retained. Guard is not an alternative full MCP Bot Mode and remains off until separately configured and run. All existing approval and permission checks remain. Experimental source-only release; full test run and live moderation validation pending. See the current queue/moderation guide and Persian Guard guide.

---

# V2.1.0 Ultimate Native (experimental prerelease)

Consolidates V2.1 Betas 1–6 with native UID mentions. 26 tools, automatic event replies, faster event processing, group roster and sender IDs, per-event latency tracing, no shared hourly tool budget. Poll fixes carried forward. Earlier beta deployment verified real webhook delivery, automatic reply transmission and member retrieval; final release tests and actual mention notifications pending. Source only; private state, credentials and runtime executables excluded. Existing local state and subscriptions can be reused.

---

# V2.0.0 Native Ultimate (public prerelease)

V2 consolidates the Native V1.1.6 improvements and all six development stages (Alpha 1–3, Beta 1–3). Based on the tested Beta 3 code; only version metadata, descriptive text, ignore rules and documentation/artwork are refreshed.

## Highlights
- 22 scoped MCP tools, no browser automation.
- Verified native incoming message listener and bounded event buffer.
- Authenticated loopback Streamable HTTP plus existing stdio.
- Official MCP Events discovery, subscription lifecycle and signed HTTPS callback verification.
- Private HTTP tunnel integration, persistent expiring subscriptions, bounded retry and safe diagnostics.
- Fixed Node TLS options in DNS-pinned HTTPS requests; certificate hostname verification remains enabled.
- Standalone SWA anywhere in a current human request, with existing separate opt-ins and host approval controls.
- Completely rewritten README and deployment guide.

## Verified on December 22, 2026
Beta 3 on Altare: 84/84 tests passed; HTTP tool smoke test passed; native event capture previously observed; official OpenAI subscription accepted with callback HTTP 200 and one active subscription.

## Limits
First actual webhook delivery and ChatGPT task execution are pending confirmation. Automatic AI replies are not implemented. No durable replay or guaranteed event delivery; HTTP integration only tested on Linux/Altare. Experimental poll rendering/voting/modes and Windows V2 not fully verified. Keep secrets local. See README and deployment guide for scope, risk and recovery.

## Install / upgrade
Use the tagged source; stop existing services, run npm test, follow the deployment guide. Existing Beta 3 state and token can be reused. No extra credentials or binaries are included. No live deployment is changed by publishing this release.

---

# Earlier release history

## V1 Native — 1.0.0 (experimental)

Browserless Node.js 22+ backend, Windows and Linux/Altare launchers, live OTP enrollment and 20-message retrieval confirmed on Altare. Sender resolution and four new scoped read tools require live verification. Install using the root README. No tunnel executable or private state is included.

## V1 Ultimate — 1.0.0

Original Windows browser-based edition, distributed as BaleMCP-V1-Ultimate.zip. Requires Chrome and Playwright; do not disable its sandbox. Source release only. Keep the two editions' separate state directories. Never publish account data or runtime keys.

## V1.1 Native — 1.1.0 (experimental)

19 tools; adds experimental poll creation, aggregate results, voting and own-poll closure with separate local opt-in and explicit approval. V1 sender-name lookup and plain-text/reply sends verified on Altare; V1.1 polls are not live verified. Source only. Never include private state in release assets.

Publish a prerelease from an authenticated GitHub CLI after the commit is verified: `gh release create v1.1.0-native --repo Iliasoli/BaleMCP --target main --title "BaleMCP V1.1 Native" --prerelease --notes "Experimental native polls; live poll tests pending."`.

## V1.1.1 Native (candidate prerelease)

Scoped group summary decoder, bounded read-only fallbacks and explicit partial status; six new mocked regression tests and two SDK codec tests. Live group metadata and poll writes still need verification.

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
