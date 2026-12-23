# V3 Cloud roadmap (proposed)

| Milestone | Deliverable | Gate |
|---|---|---|
| 3.0.0-alpha.1 | Rust OAuth resource gateway, read-only isolated native workers, strict mappings, tests and docs | Build, full native suite, Rust mock routing tests; no public traffic |
| 3.0.0-alpha.2 | Dedicated test sandbox, compatible provider, HTTPS ingress, two synthetic accounts and revocation tests | Independent authorization review; no personal credentials; verify current OAuth client interoperability |
| 3.0.0-alpha.3 | Approved owner-controlled account linking, stronger worker isolation, encrypted session storage, persistent shared host budget and safe disconnect | Verify Bale permission and supported authentication route first; consenting accounts only; security and deletion tests |
| 3.1 Beta | Invitation-only self-service, resource quotas, audit without content, scoped access and revocation | External security review, load tests, abuse response and retention/privacy policies |
| 3.2+ | Optional event/read improvements, separately reviewed write permissions | Explicit user authorization, idempotency, freshness, platform rules and security tests; never enable by default |

Rust is used for the network gateway, token verification orchestration, limits and account routing. The tested Node native backend is retained for protocol compatibility. A later Rust protocol port requires fixture parity, permission verification, and rate-limit regression tests, not just a rewrite.

Do not publish the existing personal tunnel or expose all 50 tools to Cloud. Do not add a website that collects Bale OTPs until a secure, platform-permitted enrollment flow has been selected and reviewed. If personal-account automation is not permitted, evaluate an official Bot API-only cloud service instead.
