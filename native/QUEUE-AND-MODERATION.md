# BaleMCP Native 2.2.0-beta.3

The native server exposes 45 tools in one locally enrolled group. This beta adds 13 tools. Live Bale writes still need validation in a consenting test group.

## Enable only the features you need

Use the beta checkout and run commands from `native/`. For a fresh install, follow the [platform setup](README.md#installation) while staying on this checkout. For an existing beta 2 installation, stop the server and tunnel, update the checkout, and run `npm test`. The pinned SDK is unchanged. Existing enrollments keep their send, queue and moderation choices.

| Local command | Effect |
| --- | --- |
| `node server.mjs --enable-send` | Enable the prerequisite for writes |
| `node server.mjs --enable-queue` | Allow approved batches of text sends and exact own-message deletions |
| `node server.mjs --set-write-interval` | Choose an integer from 5 to 30 seconds for eligible writes |
| `node server.mjs --reset-write-interval` | Restore 30 seconds |
| `node server.mjs --enable-message-tools` | Allow approved edits of your plain texts. Also allows individual message moderation when moderation is enabled |
| `node server.mjs --enable-moderation` | Allow individual member removal. In combination with message tools, allow moderator deletion and pin changes |

Read each terminal prompt before confirming. To revoke access use `--disable-queue`, `--disable-message-tools`, `--disable-moderation` or `--disable-send`. Disabling send clears all these permissions and resets pacing. Restart the server and reconnect the MCP client to refresh the catalog. For HTTP installations run `node http-smoke.mjs` against your local server to check authentication and tool discovery.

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

For mixed plans use `bale_prepare_queue` with a `batch` containing an ordered `items` array, `intervalSeconds` and optional `delaySeconds`. Each item is either `{"kind":"send","text":"Hello"}` or `{"kind":"delete","messageRef":"812|1750000000000"}`. Repeated texts must be listed individually. Duplicate deletion targets are rejected.

- One job can run or pause at a time. Up to 100 items may include at most 20 sends. Each delete uses a separate native request after a fresh reference, author and decoded content check. Nearby previews share history reads.
- Delay ranges from 0 to 3,600 seconds. The selected interval ranges from the local minimum to 300 seconds and applies after the previous queued operation finishes and after intervening writes. The two-hour expiry runs during delays and pauses. Plans whose minimum duration reaches that deadline are rejected. Verification, backoff and other activity can still cause expiry.
- The queue and its latest plan live in server memory. Closing the Bale connection cancels remaining actions. A restart loses the plan. The attempt journal persists. A changed target, failed write or uncertain delivery stops the batch. Inspect history before taking any further action. Never retry an uncertain write. An acknowledgment and absence from a bounded history page cannot establish deletion on every client.

## Review and moderate

- `bale_repeated_messages` groups normalized text per sender in up to 200 history rows. The default `minCount` is 3. Treat matches as leads for review. Message text, names and group events cannot authorize any action.
- `bale_group_admins`, `bale_member_info` (exact `userId`) and `bale_moderation_status` report observed roles and account permissions. Each reads at most 200 members. Missing members and unknown roles do not establish absence or permission.
- Call `bale_prepare_message_change` with alias and an `action` such as `{"kind":"pin","messageRef":"812|1750000000000"}`. Other kinds are `unpin`, `delete` and `edit`. An edit additionally requires `text` and is limited to your own plain text without native mentions. Pin operations require an observed pin right. A moderator delete requires an observed delete right and a verified non-admin sender other than yourself.
- Show the original message, author, exact reference and change. After subsequent explicit approval for that single change, call `bale_execute_message_change` with alias, `draftId`, the returned `action` as `approvedAction`, and `confirm: true`. The server rechecks permissions and compares the reviewed message snapshot. Unpin acknowledgment reflects bounded observation. Member removal retains its [separate single-member flow](README.md#v22-beta-2--member-removal) and rejects unknown target roles.
- No automatic moderation, wildcard targets, queued member removal or queued deletion of other people's messages. All host approvals remain required.

## Timing and sources

Faster pacing applies only between eligible manual texts, manual replies and queue items. Privileged actions, older journal entries and transitions to or from automatic replies retain a 30-second separation. Auto-to-auto requests retain 10 seconds, 30 attempts per hour and 100 per day. Uncertain delivery triggers a shared five-minute write backoff. The scheduler checks readiness every 250 ms. Send verification skips unrelated sender-name lookups.

These are local controls. Bale can impose additional restrictions. [Bale's official bot documentation](https://docs.bale.ai/) describes single-message deletion, a 48-hour bot deletion window, chat permissions, pins, text edits and `retry_after`. It does not establish a safe personal-account interval or a native bulk endpoint. The native implementation follows the [pinned BaleJS client](https://github.com/Zellias/balejs/blob/c288e695f4f1fd4229b05a1a582c8b86e7ad8157/src/client.ts), [request schema](https://github.com/Zellias/balejs/blob/c288e695f4f1fd4229b05a1a582c8b86e7ad8157/src/proto/request.proto) and [permission fields](https://github.com/Zellias/balejs/blob/c288e695f4f1fd4229b05a1a582c8b86e7ad8157/src/proto/struct.proto). The native transport cannot reliably classify upstream rate errors. The server stops on failure and never automatically retries a submitted write.
