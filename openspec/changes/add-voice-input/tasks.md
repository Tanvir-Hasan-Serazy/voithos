# Tasks

## 1. Project baseline

- [x] 1.1 Add `.gitignore` covering `node_modules/`, `dist/`, `config.json`, `.env`, `.env.*`, `logs/`, `models/`, and `tmp/`; verify with `git check-ignore -v` for the personal config, model file, and logs paths.
- [x] 1.2 Switch `package.json` to ESM (`"type": "module"`), add `dev`, `test`, and `typecheck` scripts, and update `tsconfig.json` (`types: ["node"]`, include `src` and `tests`, remove unused JSX/declaration/source-map settings while keeping strict flags); verify `npx tsc --showConfig` reports Node types and the expected includes, and `npm pkg get type scripts` shows the new values.

## 2. Configuration

- [ ] 2.1 Add `config.example.json` and implement the Zod-validated config loader in `src/core/config.ts` with fields `ffmpegPath`, `whisperCliPath`, `whisperModelPath`, `micDevice`, config-relative path resolution, and PATH lookup for bare command names; verify unit tests in `tests/core/config.test.ts` cover valid load, missing file, malformed JSON, schema failure, relative path resolution, and bare command handling.
- [ ] 2.2 Document setup and configuration in `README.md`: installing/confirming FFmpeg, locating `whisper-cli.exe`, downloading `ggml-base.en.bin` into `models/`, copying `config.example.json` to `config.json`, and discovering the exact microphone name via `ffmpeg -hide_banner -list_devices true -f dshow -i dummy` (noting trailing spaces must be copied); verify the documented commands and paths match the example config.

## 3. Process execution

- [ ] 3.1 Implement `src/platform/process.ts` using argv-only `spawn` with no shell, bounded stderr tail, typed spawn/exit/timeout errors, single-settlement on `error`/`close`, and an interactive start helper for stdin control; verify unit tests in `tests/platform/process.test.ts` (spawning `process.execPath` for success, non-zero exit, preserved argv with spaces, missing executable, and timeout) pass.

## 4. Recording

- [ ] 4.1 Implement the Windows DirectShow capture argument builder in `src/platform/windows.ts` producing 16 kHz mono 16-bit PCM WAV arguments with the microphone device as a single argv element; verify unit tests in `tests/platform/windows.test.ts` cover the exact argument order and a device name containing spaces and a trailing space.
- [ ] 4.2 Implement `src/input/recorder.ts` for a single recording session: unique temp path under `os.tmpdir()/voithos/`, FFmpeg start with stdin pipe, stop via `q` with a bounded wait and kill fallback, and typed recording errors; verify unit tests in `tests/input/recorder.test.ts` with fake process handles cover graceful stop, stop-timeout kill, early FFmpeg failure, spawn failure, and unique temp paths.

## 5. Speech-to-text

- [ ] 5.1 Implement `src/input/speech-to-text.ts` to run `whisper-cli -m <model> -f <wav> -l en -nt -np` with the 60-second timeout, strip bracketed non-speech annotations, collapse whitespace, treat empty output as no speech, and report missing executable/model, non-zero exit, and timeout errors; verify unit tests in `tests/input/speech-to-text.test.ts` with a fake process runner cover normal text, multiple bracket tags, blank output, and each failure kind.

## 6. Orchestration and entry point

- [ ] 6.1 Implement `src/input/voice-input.ts` as the idle -> recording -> transcribing state machine: ignore triggers while busy, run the sequential recorder-then-transcription flow, skip transcription when the WAV is below the ~0.3-second size threshold, always delete the WAV in `finally`, compute stop-to-transcript timing, and map typed errors to user-facing messages; verify unit tests in `tests/input/voice-input.test.ts` with fakes cover success with cleanup and timing, too-short skip, transcription failure cleanup, failed cleanup on interruption, and ignored triggers while transcribing.
- [ ] 6.2 Implement `src/output/console.ts` and `src/index.ts` to load config (exit with a clear error when invalid), run the readline Enter-toggle loop, print prompts/transcripts/timing/errors, and handle Ctrl+C by stopping any active child, deleting temp audio, and exiting cleanly; update `README.md` with `npm run dev` usage, and verify by running with a missing or invalid `config.json` (readable error, non-zero exit) and with `npm run typecheck` passing.

## 7. Acceptance and measurements

- [ ] 7.1 Prepare the local runtime: place `ggml-base.en.bin` under `models/`, copy and fill `config.json` with the FFmpeg path and the exact microphone device, and confirm `whisper-cli.exe` accepts the configured model and `-m/-f/-l/-nt/-np` flags; verify the app starts to the idle prompt and completes one recorded utterance.
- [ ] 7.2 Exercise failure and interruption paths manually: invalid microphone name, missing Whisper path, recording shorter than 0.3 seconds, silent recording, transcription timeout or failure, and Ctrl+C during recording and transcription; verify each shows the expected message, returns to idle or exits cleanly, leaves no temporary WAV files in the temp folder, and leaves no running FFmpeg/Whisper processes.
- [ ] 7.3 Run the voice acceptance check with ten short spoken commands, record how many are transcribed correctly, and capture stop-to-transcript delay and peak RAM for Node idle, recording (Node + FFmpeg), and transcription (Whisper peak) using Task Manager or PowerShell process measurement; verify the recorded numbers are noted with the results.

## Workflow follow-up

- Review and archive the change after the tasks above are complete.
- Commit the implementation after archiving.
