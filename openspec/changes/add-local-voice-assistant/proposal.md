# Proposal

## Why

Voithos currently transcribes speech but only prints the transcript, so it cannot answer spoken questions or carry out simple spoken requests. This change turns the existing push-to-talk pipeline into a local-first voice assistant while keeping the model provider replaceable for a future cloud adapter such as Gemini.

## What Changes

- Send recognized utterances to a configurable local language-model provider and speak answers aloud using a selectable Kokoro voice while also printing them in the console.
- Route supported app-launch requests to a dedicated Windows action handler, using an explicit configured allowlist rather than executing arbitrary commands.
- Add a provider interface and configuration boundary so a future cloud provider can be added without changing conversation orchestration; this change implements only the local provider.
- Preserve the current push-to-talk controls, transcription behavior, cleanup, error reporting, and console visibility.
- Add tests for conversation flow, provider failures, spoken output, and safe app-launch routing.

## Capabilities

### New Capabilities
- `assistant`: Interprets transcribed user utterances, returns answers, and dispatches supported actions through safe adapters.
- `speech-output`: Speaks assistant responses aloud and reports speech-output failures without crashing the app.

### Modified Capabilities
None.

## Impact

- Extends `src/index.ts` and adds assistant orchestration, a local-model adapter, Windows app-launch handling, and speech-output modules under `src/`.
- Extends validated `config.json` with local-model and permitted-app settings; the existing voice capture and Whisper configuration remain in place.
- Requires a locally installed Ollama runtime/model and a local Kokoro TTS runtime/model; the initial voice will be a configurable British male voice, with `bm_george` as the first candidate to audition.
- No cloud API or API key is required in this change. The provider boundary is reserved for a later Gemini-compatible cloud adapter; its credentials and provider-specific behavior are not introduced now.
