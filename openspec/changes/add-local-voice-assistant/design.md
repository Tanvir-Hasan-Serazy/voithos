# Design

## Context

See `proposal.md` for motivation. The current app is a Windows-first TypeScript CLI: `src/input/voice-input.ts` records and transcribes sequentially, then emits transcript events; `src/index.ts` wires that flow to console output. Configuration is validated from the project-root `config.json`, and child processes are started through an argv-only helper with no shell. There are no main specs yet; this change therefore defines the assistant and speech-output capabilities as new specs.

## Goals / Non-Goals

**Goals:**
- Keep the existing push-to-talk and Whisper stages intact and add a sequential assistant stage after transcription.
- Use a local model for answers, a local Windows speech synthesizer for spoken responses, and a small explicit app-launch action surface.
- Make model selection provider-neutral so a future Gemini adapter can be added without changing the conversation coordinator.
- Keep user speech as data: do not execute model output or pass recognized text to a shell.

**Non-Goals:**
- Implement a Gemini/cloud provider, remote speech recognition, wake-word listening, or a background service in this change.
- General-purpose automation, arbitrary PowerShell/command execution, broad desktop control, or unrestricted LLM tool calling.
- Replace the current Whisper speech-to-text model or change push-to-talk controls.

## Decisions

### 1. Provider-neutral assistant with Ollama as the first local provider

Define a small provider interface that accepts the recognized text and returns a text answer. Implement the initial adapter against Ollama's local HTTP API, configured with a local base URL and model tag. Keep provider selection and conversation orchestration separate; do not silently fall back to a network provider.

This keeps the local model lifecycle outside the app's process while avoiding a heavyweight Node model dependency. A direct llama.cpp binding was considered, but it adds native packaging and model-loading concerns. A later Gemini adapter can implement the same interface and read its credential from an environment variable; no Gemini account, API key, or cloud code is part of this change.

### 2. Deterministic, allowlisted app launching

Recognize a narrow launch form such as “open <alias>” before sending ordinary questions to the language model. Resolve aliases only through a validated config map to an explicit executable path and fixed argument list. Start the configured executable with argv-only `spawn` and `shell: false`; never use a model-generated executable, arguments, or shell command. Use a small sample allowlist in the example config and let users add entries intentionally.

This provides the requested app-opening behavior without granting an LLM general machine access. LLM tool calling and arbitrary natural-language command interpretation were rejected for this first action because they expand the trust boundary and make success harder to verify.

### 3. Local neural speech output through Kokoro

Add a local Kokoro TTS adapter using the Kokoro ONNX runtime and its local model/voice files. Keep the TTS invocation behind an adapter so the rest of the app does not depend on a particular model package. Make the voice a validated config setting; use `bm_george` as the initial British male candidate, and allow the user to audition/select another included Kokoro voice. Report synthesis errors separately so a failed voice does not suppress the visible answer or end the app.

This avoids a cloud TTS dependency and provides a more natural neural voice than the Windows default. The Kokoro-82M model is Apache-licensed; verify licenses for runtime components and any selected voice files as part of setup. A cloud TTS service was rejected because it would add network use and potentially expose conversation text. The goal is a generic polished assistant voice, not an imitation of a specific actor or copyrighted character performance.

### 4. Sequential pipeline and turn behavior

Keep recording and Whisper transcription sequential as today. After a non-empty transcript, print it, route recognized launch aliases to the app adapter, and send other utterances to the configured provider. Display the answer, then speak it; return to the ready prompt only after handling finishes. Preserve existing temp-WAV cleanup in `finally`. Empty/no-speech recordings do not invoke the assistant.

The exact assistant prompt should set expectations for concise, helpful answers and explicitly state that it cannot perform actions beyond the configured app-launch adapter. No conversation history is persisted in this change; each utterance is an independent turn.

### 5. Configuration and secrets

Extend the Zod-validated config with provider selection, the local model endpoint/model tag, and a permitted-application map. Keep app executable paths and argument arrays in config. Do not add a cloud key field; future cloud credentials belong in environment variables. Update `config.example.json` and README with local runtime/model setup and example allowlist configuration.

## Risks / Trade-offs

- [Local model runtime or model is missing, slow, or too large] → Give clear setup/runtime errors; do not fall back to a cloud service; document that response speed and quality depend on the selected local model.
- [A model answer is inaccurate] → Treat answers as informational text, do not execute them, and keep app actions deterministic and allowlisted.
- [TTS dependencies or voice assets are missing] → Report the missing runtime/model/voice clearly, retain the visible answer, and document the one-time local setup.
- [App aliases or configured paths are mistyped] → Validate config shape at startup and report launch failures without terminating the voice loop.
- [Long model or speech-output operations make the CLI appear unresponsive] → Display clear processing status, prevent overlapping turns, and make shutdown cancel/stop child processes with bounded waits.
- [A future “free” cloud tier changes availability or pricing] → Keep Gemini as a separate future adapter; do not promise free service or include it in this local-only implementation.

## Migration Plan

1. Install the local Ollama runtime and pull a chosen model outside the app.
2. Extend the example and local config with provider, model, and app allowlist settings.
3. Install the local Kokoro ONNX runtime and voice assets, then implement and test provider, action, and speech adapters independently before connecting them after transcription.
4. Verify existing voice-input tests still pass and add manual checks for a local question, a permitted app launch, an unpermitted app request, spoken output, and provider/TTS failures.

Rollback consists of selecting the prior console-only flow and removing the new local-model and app settings; existing microphone and Whisper configuration remains valid after reverting the code change.
