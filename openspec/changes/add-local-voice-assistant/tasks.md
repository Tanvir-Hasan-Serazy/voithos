# Tasks

## 1. Local model provider

- [ ] 1.1 Extend validated configuration and `config.example.json` with provider selection, Ollama base URL, and model tag while preserving current voice settings; verify config tests cover valid, missing, and malformed provider settings.
- [ ] 1.2 Implement the provider-neutral assistant interface and Ollama local HTTP adapter with bounded request timeout and readable runtime/model errors; verify unit tests cover successful response, unavailable runtime, invalid response, and timeout.
- [ ] 1.3 Document installing Ollama, pulling a local model, configuring its model tag, and the no-cloud-fallback behavior in `README.md`; verify each documented command and config key matches the example.

## 2. Safe app-launch actions

- [ ] 2.1 Add a validated permitted-app map to configuration and example config, with aliases mapped to executable paths and fixed argv arrays; verify config tests reject malformed entries and preserve paths/arguments.
- [ ] 2.2 Implement deterministic matching for the supported “open/launch <alias>” form and spawn only the configured executable with argv and no shell; verify tests cover permitted, unknown, malformed, and failed launches without executing arbitrary utterance text.
- [ ] 2.3 Document how to add an explicitly permitted application and explain that unlisted apps and arbitrary commands cannot be launched; verify the example config demonstrates a safe application entry.

## 3. Local neural spoken responses

- [ ] 3.1 Implement a Kokoro ONNX speech-output adapter with local model/voice assets and a validated selectable voice setting, defaulting to the `bm_george` candidate; verify tests cover synthesis success, invalid/missing voice, runtime failure, and response text passed as data rather than executable input.
- [ ] 3.2 Add local Kokoro setup, voice selection/audition, and Windows troubleshooting to `README.md`; verify documented runtime/model paths, voice setting, and license notes match the implementation and no cloud speech service is required.

## 4. Assistant orchestration

- [ ] 4.1 Implement assistant turn handling after successful non-empty transcription: print the transcript, route allowlisted app requests, answer other utterances through the configured provider, display answers, and speak non-empty answers; verify unit tests cover question, launch, empty response, provider failure, and TTS failure.
- [ ] 4.2 Preserve sequential processing, return to the ready prompt after each outcome, and stop/cancel active assistant or speech child work on Ctrl+C; verify orchestration tests cover busy triggers, shutdown, and failure recovery.

## 5. Integration acceptance

- [ ] 5.1 Run `npm test` and `npm run typecheck`; verify both pass with the existing voice-input tests unchanged or updated only for the new downstream handling contract.
- [ ] 5.2 Manually verify one spoken question produces a visible answer in the selected Kokoro voice, one permitted app request launches its configured app, an unlisted app request is declined, and provider/TTS failures return to the ready prompt; record the local model/runtime, TTS voice, and setup prerequisites.
