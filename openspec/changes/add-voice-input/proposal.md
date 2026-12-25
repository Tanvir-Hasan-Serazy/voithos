# Proposal

## Why

Voithos is voice-first, but nothing yet turns speech into text. A reliable local pipeline from push-to-talk to printed transcript must exist before routing commands, tools, or an optional LLM can be built on top of it. This change proves Windows microphone capture, local Whisper transcription, process lifecycle, cleanup, and error recovery while measuring the project's latency and memory targets.

## What Changes

- Establish the project baseline: ESM package settings, strict TypeScript with Node types, `dev`/`test`/`typecheck` scripts, and a `.gitignore`.
- Add Zod-validated configuration (`config.json` with a committed `config.example.json`) for FFmpeg, `whisper-cli`, the `base.en` model, and the microphone device.
- Record with FFmpeg DirectShow to a 16 kHz mono 16-bit PCM WAV file; Enter starts recording and Enter stops it.
- Stop FFmpeg gracefully through its stdin (`q`) with a timeout and kill fallback; finalize and clean up audio reliably on success, failure, and Ctrl+C.
- Transcribe each utterance with `whisper-cli` run on demand, parse its stdout, strip special tokens, and treat empty output as "no speech".
- Map microphone, recording, and transcription failures to clear, non-fatal user messages; skip transcription for recordings that are too short.
- Report stop-to-transcript timing in the console and capture manual measurements for latency and peak RAM.
- Add unit tests with fakes for FFmpeg arguments, Whisper output parsing, error mapping, and orchestration cleanup.

Out of scope: router, normalization, tool registry, tools, typed input mode, unmatched-command logs, hotkeys, background start, speech output, LLM integration, wake word, Linux support, and GPU vs CPU tuning.

## Capabilities

### New Capabilities

- `voice-input`: Push-to-talk recording and local speech-to-text on Windows, including recording lifecycle, temp-file cleanup, empty-speech detection, and failure behavior.

### Modified Capabilities

None.

## Impact

- Affects the initial scaffold: `package.json`, `tsconfig.json`, `.gitignore`, and new source under `src/` (`index.ts`, `core/config.ts`, `input/`, `platform/`, `output/`) plus `tests/`.
- Dependencies: keeps the existing `zod` runtime dependency and existing dev dependencies; no new packages.
- External prerequisites: `ffmpeg` (installed), `whisper-cli` (existing Shotcut bundle at `C:\Program Files\Shotcut\whisper-cli.exe`), and the `ggml-base.en.bin` model (must be downloaded and configured).
