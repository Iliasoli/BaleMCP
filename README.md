# BaleMCP V1 Native

Browserless MCP bridge for Bale user accounts. Windows and Linux (including Altare containers) share a single Node.js backend and have separate launchers. **Experimental native port: live authentication and messaging have not yet been verified.** No Chrome, Playwright, Xvfb or VNC required.

- [Linux / Altare setup](native/README.md#linux--altare)
- [Windows setup](native/README.md#windows)
- [Native source](native/)
- [Security and limitations](native/README.md#state-and-recovery)

Uses the MIT-licensed [BaleJS SDK](https://github.com/Zellias/balejs) at a pinned revision, installed locally by the setup script. The official OpenAI Secure MCP Tunnel runtime is not bundled. Source only, no compiled platform binaries. Never commit account credentials, sessions, tunnel keys or private messages.
