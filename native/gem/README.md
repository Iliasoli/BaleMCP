# BaleMCP V1 Gem (experimental)

An independent branch based on v2.5.0-native. A local Node.js terminal assistant uses Google's Gemini Developer API with user-supplied credentials and the existing BaleMCP stdio server. No OpenAI subscription, tunnel, public listener, or Gemini-specific npm dependency is required. This is not a plugin inside gemini.google.com or ChatGPT.

## Eligibility and privacy

Use only where Google permits Gemini API use, with an eligible account, age and purpose. See [terms](https://ai.google.dev/gemini-api/terms), [available regions](https://ai.google.dev/gemini-api/docs/available-regions), and [pricing](https://ai.google.dev/gemini-api/docs/pricing). A free tier is not guaranteed for every project/model; ensure billing is disabled on the AI Studio project if you require free-only usage. The client cannot verify billing status, does not enable billing, and never falls back to another provider/model. Free-tier prompts and returned group content may be used to improve Google's services. Obtain participant permission and do not transmit private/sensitive content. Each model-requested Bale read requires terminal approval before reading and transmitting its result to Google. Previously approved results can remain in the current in-memory conversation until /clear or exit. No transcript is written by the client.

## Install on the same machine as the native server

Stop the old HTTP/stdio server and tunnel before use. The exclusive state lock prevents concurrent access. Do not delete the saved session, bypass rate limits, or start during a cooldown. Existing installations can reuse the state and built SDK; fresh installs require the original native setup and local enrollment.

    git clone --branch v1-gem --single-branch https://github.com/Iliasoli/BaleMCP.git
    cd BaleMCP/native
    bash linux/setup.sh
    npm test
    node server.mjs --enroll

For Windows use windows/setup.ps1 in PowerShell instead of linux/setup.sh. Skip enrollment when already enrolled. Run the existing node server.mjs --connection-status offline to check the cooldown.

Create your own API key at https://aistudio.google.com/apikey on an eligible project. Keep the key out of the repository, chat, shell history and command-line arguments.

Bash:
    
    read -rsp 'Gemini API key: ' GEMINI_API_KEY; echo
    export GEMINI_API_KEY
    export GEMINI_MODEL=gemini-3.5-flash-lite
    npm run gem:models
    npm run gem
    unset GEMINI_API_KEY

PowerShell 7:

    $env:GEMINI_API_KEY = Read-Host "Gemini API key" -MaskInput
    $env:GEMINI_MODEL = "gemini-3.5-flash-lite"
    npm run gem:models
    npm run gem
    Remove-Item Env:GEMINI_API_KEY

The model list command contacts Google only; listed models may not be usable on your project or free tier. The default is gemini-3.5-flash-lite; choose an available Gemini text/function-calling model using GEMINI_MODEL.

## Usage

Type ACCEPT after the disclosure, then ask a question in English or Persian. Example: "Summarize the last 10 messages in school". Type READ only when you agree to disclose the requested content. The client permits at most two model-requested reads and four Gemini requests per prompt, with a 20-message limit per history read. It stops on RPC errors, quota errors or incomplete output; no retries. The --gem-stdio native mode disables event polling and webhooks, and exposes only six read tools and four manual draft/send/reply tools. No autonomous replies, queue, moderation, reactions through the CLI, image reads or private history in V1 Gem. The original modes remain unchanged.

Local commands (not forwarded to Gemini):
- /status — inspect the native connection and cooldown
- /aliases — show locally approved aliases
- /send school Hello — prepare exact plain text; type SEND after reviewing
- /reply school RID|DATE Hello — prepare an exact quoted reply; type SEND after reviewing
- /clear — clear conversation memory
- /exit — close local client and native subprocess

Writes require the original local send opt-in; use node server.mjs --enable-send with all processes stopped if needed, only after cooldown. The client never invokes a write from model output, preserves draft review, and does not retry unknown delivery. The native backend still enforces the enrolled group, permissions, pacing and persistent Bale cooldown. The terminal must be interactive. The existing native session and credentials stay local, and the Gemini API key is not passed to the native subprocess by the SDK's default environment allowlist.

## Validation

Run npm test (includes gem/core.test.mjs). Tests are mocked and do not require a Google key or live Bale account. Live provider/model access, actual tool calling and platform-specific setup still need user verification. V1 Gem does not fix upstream Bale limits. Keep the current cooldown intact.
