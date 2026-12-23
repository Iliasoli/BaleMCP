# V2.6.8 — multi-channel access

Up to 20 locally approved read-only channels. Existing single-channel settings migrate on load, retaining the existing alias, event and image opt-ins. New channels default to manual reads only. No account login or automation needed for manual reads.

Stop the running MCP and tunnel before local configuration (state lock). In native/:

- `node server.mjs --add-channel` (repeat per channel; choose unique aliases).
- `node server.mjs --list-channels`
- `node server.mjs --remove-channel` (select exact alias and confirm).
- `node server.mjs --enable-channel-events` (optional; existing webhook configuration required).
- `node server.mjs --disable-channel-events`
- `node server.mjs --enable-channel-images` / `--disable-channel-images` (per alias, event images only).

Restart MCP and tunnel and refresh the connected tool metadata. Use `bale_read_messages` with `mode: recent` (up to 50) or `mode: history` (up to 200), and the approved channel alias. Channel reads are live, with bounded pagination and no sender-name lookup. Search/filter, writes, membership actions and replies remain unavailable for channels. Existing webhook subscription cap remains eight total.

Run `npm test` before deployment. No SDK or dependency changes.
