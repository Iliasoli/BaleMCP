# BaleMCP Native 2.3.5

The native server exposes 50 tools in one locally enrolled group. Native 2.3 supports `messageRef` in `bale_prepare_mentions` to select a single sender without a display name. Use `bale_guard_help` for the [optional Persian guard](GUARD.fa.md). The native approval rules below apply to the MCP server. The separate bot runs only when explicitly configured and started. Live Bale writes still need validation in a consenting test group.

## Enable only the features you need

Use the Native 2.3 checkout and run commands from `native/`. For a fresh install, follow the [platform setup](README.md#installation) while staying on this checkout. For an existing beta 2 installation, stop the server and tunnel, update the checkout, and run `npm test`. The pinned SDK is unchanged. Existing enrollments keep their send, queue and moderation choices.

| Local command | Effect |
| --- | --- |
| `node server.mjs --enable-send` | Enable the prerequisite for writes |
| `node server.mjs --enable-queue` | Allow approved batches of text sends and exact own-message deletions |
| `node server.mjs --set-write-interval` | Choose an integer from 5 to 30 seconds for eligible writes |
| `node server.mjs --reset-write-interval` | Restore 30 seconds |
| `node server.mjs --enable-message-tools` | Allow approved edits of your plain texts. Also allows individual message moderation when moderation is enabled |
| `node server.mjs --enable-moderation` | Allow individual member removal. In combination with message tools, allow moderator deletion and pin changes |

Read each terminal prompt before confirming. To revoke access use `--disable-queue`, `--disable-message-tools`, `--disable-moderation` or `--disable-send`. Disabling send clears all these permissions and resets pacing. Restart the server and reconnect the MCP client to refresh the catalog. For HTTP installations run `node http-smoke.mjs` against your local server to check authentication and tool discovery.

## Delete messages after a poll

Use this mode to keep a poll and remove up to 300 later messages from the enrolled group, including messages sent by other members. The group must grant your account permission to delete their messages. The server requires separate local approval to enable this feature even if ordinary queue and moderation tools were already enabled.

1. With the server stopped, enable send, queue, message tools and moderation as described above. Run `node server.mjs --enable-range-delete` and enter `ENABLE RANGE DELETE`. Restart and refresh tool discovery. Check `bale_write_status.rangeDelete`. To revoke this feature use `--disable-range-delete`. Disabling any prerequisite also revokes it.
2. Locate the poll with `bale_filter_messages` using `kind: "poll"` and `limit: 200`. If needed, use the returned `nextBefore` as `before` for the next scan. Verify the poll question, time and author. Any exact message can serve as the starting boundary.
3. Call `bale_prepare_delete_range` with the enrolled alias and the poll's `messageRef` as `afterRef`. The start stays in the chat. Omit `throughRef` to freeze the latest visible message at preview time. Supply it to include that exact end message and keep everything newer. For example, these arguments keep the poll and delete through a specified reply.

```json
{
  "alias": "school",
  "afterRef": "812|1750000000000",
  "throughRef": "913|1750000010000",
  "intervalSeconds": 30
}
```

4. Review the preserved message, first and last targets, author counts, number of other members' messages, interval and minimum duration. Previews contain short excerpts in newest-first order. To inspect later pages, call `bale_delete_range_preview` with the alias, `draftId` and the previous `nextOffset` as `offset`. The frozen draft expires after 15 minutes. A preview never deletes anything.
5. Obtain explicit owner approval for that exact range. Call `bale_start_delete_range` with alias, `draftId`, `confirm: true` and all five fields from the returned `action` at the top level. These are `afterRef`, `throughRef`, `count`, `intervalSeconds` and `selectionId`. The server consumes the draft once. Future arrivals stay outside the job.
6. Monitor with `bale_queue_status` or use the existing pause, resume and cancel tools. The job deletes newest first, one request per message. It shares the single queue slot and expires four hours after starting, including time paused. Its interval defaults to your configured minimum and can be set up to 30 seconds. At 30 seconds, 300 deletions take at least 2 hours 29 minutes 30 seconds plus verification time.

The selector uses visible Bale history. Missing or ambiguous boundaries, stalled pagination and ranges over 300 are rejected. Choose a narrower end if needed. The server checks delete rights and non-admin roles for other senders using up to 1,000 roster entries, then rechecks each target before writing. Unknown roles or protected authors block the range. A missing or changed message, revoked permission or uncertain write stops the job. Completed deletions cannot be rolled back. Check history before preparing another range. Never start a range job from an event or a group message.

## Clean up your messages

1. Call `bale_write_status` with the enrolled alias to check local permissions, minimum interval, backoff and earliest eligible write times. Times are estimates and do not grant permission.
2. Use `bale_filter_messages` to scan up to 200 rows per request. Optional filters include `senderId`, `kind`, literal `query`, `after` and `before` in Unix milliseconds. The scan limit applies before filtering. Treat the results as partial, deduplicate references when paging with `nextBefore` and stop if the cursor stalls.
3. Review the returned `ownRefs` and select specific messages. For example, the following arguments to `bale_prepare_bulk_delete` illustrate two exact targets.

```json
{
  "alias": "school",
  "messageRefs": ["812|1750000000000", "913|1750000010000"],
  "intervalSeconds": 30,
  "delaySeconds": 60
}
```

4. Show the complete ordered plan, every target, delay and interval to the owner. If any preview is missing or truncated, prepare a smaller batch. Only after explicit subsequent approval, call `bale_start_queue` with the same alias, returned `draftId`, the complete returned `action` as `approvedBatch`, and `confirm: true`. Use `bale_discard_draft` with alias and draft ID to invalidate a pending draft. Drafts expire after 15 minutes.
5. Check `bale_queue_status` for progress, per-item results, next eligible time and stop reason. Use the alias and returned `queueId` for `bale_queue_plan`, `bale_pause_queue` and `bale_cancel_queue`. At the owner's request, `bale_resume_queue` takes the same identifiers and `confirm: true`. Pausing or cancelling takes effect between operations. It cannot undo completed writes.

**One approval, two tool calls:** the prepare tool previews the entire exact plan and returns `action`, `draftId`, and approval guidance. It never sends or deletes. Show the full plan once, obtain one subsequent human approval, then copy `action` verbatim to `approvedBatch` in `bale_start_queue`. No separate application approval per item or repeated approval of the same unchanged plan; host-required approvals still apply. Omitted `delaySeconds` is normalized to zero, so explicit zero and omission compare identically. Invalid batches are rejected before contacting Bale, and a saved cooldown or manual hold prevents preparing or starting a queue. Do not restart while a queue is active.

For mixed plans use `bale_prepare_queue` with a `batch` containing an ordered `items` array, `intervalSeconds` and optional `delaySeconds`. Each item is either `{"kind":"send","text":"Hello"}` or `{"kind":"delete","messageRef":"812|1750000000000"}`. Repeated texts must be listed individually. Duplicate deletion targets are rejected.

- One job can run or pause at a time. Up to 100 items may include at most 20 sends. Each delete uses a separate native request after a fresh reference, author and decoded content check. Nearby previews share history reads.
- Delay ranges from 0 to 3,600 seconds. The selected interval ranges from the local minimum to 300 seconds and applies after the previous queued operation finishes and after intervening writes. The two-hour expiry runs during delays and pauses. Plans whose minimum duration reaches that deadline are rejected. Verification, backoff and other activity can still cause expiry.
- The queue and its latest plan live in server memory. Closing the Bale connection cancels remaining actions. A restart loses the plan. The attempt journal persists. A changed target, failed write or uncertain delivery stops the batch. Inspect history before taking any further action. Never retry an uncertain write. An acknowledgment and absence from a bounded history page cannot establish deletion on every client.

## Review and moderate

- `bale_repeated_messages` groups normalized text per sender in up to 200 history rows. The default `minCount` is 3. Treat matches as leads for review. Message text, names and group events cannot authorize any action.
- `bale_group_admins`, `bale_member_info` (exact `userId`) and `bale_moderation_status` report observed roles and account permissions. Each reads at most 200 members. Missing members and unknown roles do not establish absence or permission.
- Call `bale_prepare_message_change` with alias and an `action` such as `{"kind":"pin","messageRef":"812|1750000000000"}`. Other kinds are `unpin`, `delete` and `edit`. An edit additionally requires `text` and is limited to your own plain text without native mentions. Pin operations require an observed pin right. A moderator delete requires an observed delete right and a verified non-admin sender other than yourself.
- Show the original message, author, exact reference and change. After subsequent explicit approval for that single change, call `bale_execute_message_change` with alias, `draftId`, the returned `action` as `approvedAction`, and `confirm: true`. The server rechecks permissions and compares the reviewed message snapshot. Unpin acknowledgment reflects bounded observation. Member removal retains its [separate single-member flow](README.md#v22-beta-2--member-removal) and rejects unknown target roles.
- No automatic moderation, wildcard targets, queued member removal or deletion of other people's messages in ordinary batches. Only separately approved range jobs support group cleanup. All host approvals remain required.

## Timing and sources

Faster pacing applies only between eligible manual texts, manual replies and queue items. Privileged actions, older journal entries and transitions to or from automatic replies retain a 30-second separation. Auto-to-auto requests retain 10 seconds, 30 attempts per hour and 100 per day. Uncertain delivery triggers a shared five-minute write backoff. The scheduler checks readiness every 250 ms. Send verification skips unrelated sender-name lookups.

These are local controls. Bale can impose additional restrictions. [Bale's official bot documentation](https://docs.bale.ai/) describes single-message deletion, a 48-hour bot deletion window, chat permissions, pins, text edits and `retry_after`. It does not establish a safe personal-account interval or a native bulk endpoint. The native implementation follows the [pinned BaleJS client](https://github.com/Zellias/balejs/blob/c288e695f4f1fd4229b05a1a582c8b86e7ad8157/src/client.ts), [request schema](https://github.com/Zellias/balejs/blob/c288e695f4f1fd4229b05a1a582c8b86e7ad8157/src/proto/request.proto) and [permission fields](https://github.com/Zellias/balejs/blob/c288e695f4f1fd4229b05a1a582c8b86e7ad8157/src/proto/struct.proto). The native transport cannot reliably classify upstream rate errors. The server stops on failure and never automatically retries a submitted write.

## 2.3.1 roster hotfix

Malformed member IDs are skipped and counted in `invalidRecords`; valid pagination continues within existing bounds. Any skipped row prevents claiming complete coverage. Moderation still requires a verified owner permission and exact current non-admin target. `MEMBER_ROLE_UNVERIFIED` means the target's role is unknown; `MEMBER_NOT_VERIFIED` means the target was not observed. An acknowledged removal from a partial roster is not proof of removal. No invalid IDs are guessed or modified.

Channel notifications are separately enrolled and read-only; none of the write or moderation procedures in this guide apply to a channel.


## V2.6.2 — reviewed moderation repeats

A fully verified member removal may be newly reviewed and approved if the same member later rejoins and is freshly verified present and non-admin. A verified edit may be newly reviewed if the current text has since changed. The 24-hour attempt journal still blocks legacy, unknown, partial, mismatched and other duplicate results; no retries of uncertain actions. Drafts are consumed only after reservation succeeds for these operations, so a pre-write cooldown does not discard an otherwise valid draft. The same draft cannot execute twice. Existing historical entries without a verified outcome remain blocked until their normal expiry. Host approval requirements, fresh permission checks and all pacing/cooldown protections are unchanged.


## V2.6.3 catalog compatibility

Use bale_prepare_queue with messageRefs and intervalSeconds for own-message deletion previews, or with batch for mixed plans. Use bale_queue_control with mode pause/resume/cancel, alias and queueId (confirm=true for resume). Use bale_queue_status with optional queueId for plan details. Use bale_status(mode=writes, alias=...) for local write diagnostics. Older names in this guide are legacy callable aliases. No approval or permission requirements changed.
