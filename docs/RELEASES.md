# Release notes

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
