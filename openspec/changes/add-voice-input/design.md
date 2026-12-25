# Design

## Context

See `proposal.md` for motivation and `specs/voice-input/spec.md` for the behavioral contract. Current repository state and environment constraints that shape the approach:

- Empty scaffold: `package.json` is CommonJS (`"type": "commonjs"`), while `tsconfig.json` enables `verbatimModuleSyntax`, which conflicts with normal ESM import syntax. `tsconfig.json` also sets `"types": []`, hiding Node globals, and has unused JSX/declaration settings. There are no npm scripts and no `.gitignore`.
- Node `26.15.1`, TypeScript `7.1.2`, `tsx` and Vitest `5.1.2` are installed. Runtime dependency is `zod` `4.6.7` only.
- `ffmpeg` `9.1` is on `PATH`.
- `whisper-cli` is not on `PATH`. A Vulkan-enabled build is present at `C:\Program Files\Shotcut\whisper-cli.exe`; it detected the AMD Radeon RX 9060 XT and its help confirms the `-m`, `-f`, `-l`, `-nt`, and `-np` flags.
- No `ggml-base.en.bin` model was found; it must be downloaded and placed under `models/` (git-ignored).
- FFmpeg DirectShow lists `Microphone (EKSA E900 Pro )` — including the trailing space — and an alternative device path.
- Project rules: strict TypeScript, no `any` without written reason, no shell-built commands, never pass untrusted text to a shell, tests for every tool (and the voice pipeline here), OS-specific code stays in `platform/`.

## Goals / Non-Goals

**Goals:**
- A working Enter-toggle voice-to-text loop on Windows that returns the idle prompt after every outcome.
- Small, transparent modules with clear seams: configuration, process execution, recording, transcription, orchestration, console output.
- Strict sequencing of child processes so FFmpeg and Whisper never hold resources at the same time, and no Whisper process persists between utterances.
- Bounded waits everywhere (stop timeout, transcription timeout), deterministic temp-file cleanup, and cleanup on Ctrl+C.
- Unit-testable logic without a microphone, FFmpeg, or Whisper, plus manual acceptance measurements for accuracy, latency, and RAM.

**Non-Goals:**
- Routing, normalization, typed-mode commands, logs, tools, hotkeys, background operation, TTS, LLM, Linux, or GPU/CPU tuning flags.
- Auto-detecting microphone devices from FFmpeg diagnostics.
- Automatic retries or a persistent Whisper server.
- Building a general process-management framework; one small `spawn` helper is enough.

## Decisions

### 1. Project baseline: ESM, strict TypeScript, minimal scripts

- Set `"type": "module"` in `package.json`. Add scripts: `dev` (`tsx src/index.ts`), `test` (`vitest run`), `typecheck` (`tsc --noEmit`).
- Fix `tsconfig.json`: set `"types": ["node"]`, include `src` and `tests`, remove `jsx`, `declaration*`, and `sourceMap` settings not needed for this app, keep `strict`, `noUncheckedIndexedAccess`, and `exactOptionalPropertyTypes`. With `module: "nodenext"` in ESM, relative imports use `.js` extensions (tsx resolves them to `.ts`). Use `noEmit` for typechecking; no build output is required in this phase.
- Add `.gitignore`: `node_modules/`, `dist/`, `config.json`, `.env`, `.env.*`, `logs/`, `models/`, `tmp/`.
- **Why ESM:** resolves the `verbatimModuleSyntax` conflict cleanly and matches modern Node; tsx handles TS execution and Vitest handles tests without extra config. **Alternative:** disabling `verbatimModuleSyntax` and keeping CJS — fewer edits now, but then `import.meta.dirname` and modern packages become awkward; not worth it.

### 2. Configuration: validated `config.json`

- `core/config.ts` loads `config.json` from the project root (resolved from the module location, not `process.cwd()`), validates it with Zod, and exports a typed `AppConfig`.
- Schema fields for this phase: `ffmpegPath`, `whisperCliPath`, `whisperModelPath`, `micDevice` — all non-empty strings.
- Path resolution: a value containing a path separator is resolved relative to the config file's directory; a bare command name (no separator), such as `ffmpeg`, is passed to the OS for `PATH` lookup. This keeps `ffmpeg` working from `PATH` while making relative model paths independent of working directory.
- Missing or invalid config produces a readable error and exits before the interactive loop. No secrets are involved yet, so no `.env` mechanism is added.
- Commit `config.example.json`; git-ignore the real `config.json`. The example shows the installed Shotcut path, `models/ggml-base.en.bin`, and a placeholder microphone name so setup is self-documenting.
- **Why:** JSON needs no new dependency, is editable without recompiling, and Zod validation gives one source of truth for the shape. **Alternatives:** TypeScript config module (requires execution/rebuild and is less inspectable), `.env` (meant for secrets, awkward for structured config).

### 3. FFmpeg DirectShow recording

- `platform/windows.ts` builds the FFmpeg argument array:
  ```
  -hide_banner -loglevel error -y -f dshow -i audio=<micDevice>
  -ar 16000 -ac 1 -c:a pcm_s16le <wavPath>
  ```
  The device value is a single argv element (`audio=Microphone (EKSA E900 Pro )`), so spaces and the trailing space are preserved; no manual quoting. If the friendly name proves unreliable, the alternative DirectShow device path printed by `-list_devices` can be placed in `micDevice` instead.
- Discover the device manually with `ffmpeg -hide_banner -list_devices true -f dshow -i dummy`. Do not parse its output automatically: it is localized and brittle.
- Output is 16 kHz mono 16-bit PCM WAV, the format Whisper expects directly; FFmpeg resamples the microphone's native rate/channels.
- **Stop sequence (critical on Windows):** start FFmpeg with `stdio: ["pipe", "ignore", "pipe"]`; on stop, write `q` to stdin and wait for `close` up to ~3 seconds, then kill. Windows `child.kill()` is a hard termination that can leave the WAV header unfinalized, so graceful stdin shutdown is the primary path. Guard stdin `error` events (FFmpeg may exit early).
- Start a new capture only from idle; if FFmpeg exits on its own (bad device, missing executable), surface it as a recording failure.
- **Alternatives rejected:** raw PCM on stdout buffered in Node (memory, extra WAV writing), native audio bindings (build/dependency cost), auto-detection (brittle).

### 4. Process execution helper (`platform/process.ts`)

- Only `spawn` is used; never `exec`, `execSync`, or `shell: true`. Always pass an argv array; set `windowsHide: true`.
- Provide a small helper that:
  - tracks the child, buffers only the last ~8 KB of stderr, and resolves/rejects from exit code, spawn `error`, or timeout;
  - settles the promise once, listening to both `error` and `close` so a missing executable (ENOENT emits `error`, not a normal exit) can never hang the promise;
  - returns typed errors distinguishing spawn failure, non-zero exit, and timeout, with stderr tail attached for messages.
- The recorder uses an interactive child handle (stdin for `q`); transcription uses a one-shot run with a timeout. Keep both as thin wrappers over the same conventions rather than a generic job system.
- On Windows, point configuration at real `.exe` files (FFmpeg, `whisper-cli.exe`), never `.cmd` shims, which would require a shell.

### 5. Recorder, temp files, and timing

- `input/recorder.ts` owns a single recording session: start writes to a unique temp path under `os.tmpdir()/voithos/` (`recording-<timestamp>-<random>.wav`, directory created recursively); stop requests graceful FFmpeg shutdown, awaits exit, and returns the WAV path or a typed recording error.
- `input/speech-to-text.ts` wraps `whisper-cli`:
  ```
  -m <model> -f <wavPath> -l en -nt -np
  ```
  Flags were confirmed against the installed build. `-nt` removes timestamps and `-np` suppresses non-result prints so stdout is mostly the transcript; stderr is still captured as diagnostics. Timeout is 60 seconds, after which the process is killed. The Shotcut build uses Vulkan by default (RX 9060 XT was detected); no GPU/CPU flags are exposed yet. If startup or inference latency is poor, compare with `-ng` manually and tune in a later change.
- Transcript parsing: take stdout, strip bracketed annotations such as `[BLANK_AUDIO]` and `[silence]`, collapse whitespace. Empty result means "no speech".
- Too-short check before Whisper: measure the WAV file size and compare against a constant derived from 0.3 seconds at 32,000 bytes/second plus a small header allowance, avoiding an extra `ffprobe` process. Under the threshold, skip transcription and report "nothing recorded".
- **Sequential pipeline and cleanup in `input/voice-input.ts`:** state is `idle → recording → transcribing → idle`. On stop, prevent new triggers until transcription finishes, then always remove the WAV in `finally` (success, too-short, transcription failure, timeout). Waiting for FFmpeg `close` and Whisper `close` before deletion avoids Windows file-lock errors.
- Timing: record the timestamp at stop request and compute stop-to-transcript-ready time when transcription resolves; return it with the transcript for console display.
- **Alternatives:** keeping the model loaded in a server (violates the low-memory approach), playing WAV from memory (not needed), deleting on startup sweep (optional later).

### 6. Error model and user messages

- Typed error kinds at module boundaries: recorder missing/unavailable/failed/too-short; transcriber missing/failed/timeout/no-speech; config invalid. Low-level helpers throw or return these; `input/voice-input.ts` maps them to readable messages; `index.ts` prints them.
- Messages name the relevant config key (`ffmpegPath`, `whisperCliPath`, `whisperModelPath`, `micDevice`) and include a short stderr tail when useful. Every failure returns to the idle prompt; only configuration errors and Ctrl+C exit the process.
- Ctrl+C handling: `index.ts` registers SIGINT cleanup that stops an active FFmpeg or Whisper child (with a short wait where possible, then kill), deletes any temp file, and exits cleanly. Normal completion paths still use `finally`; the signal handler covers interruption.

### 7. Entry point and output

- `output/console.ts` holds small print helpers (prompt, status, transcript, error, timing) so display concerns stay out of the input pipeline and can later coexist with TTS.
- `index.ts` wires config, readline, and `input/voice-input.ts`: Enter while idle starts recording; Enter while recording stops; Enter while transcribing is ignored; transcript and timing are printed; idle prompt returns. A single text-output function serves as the future seam for typed mode and routing, but no router or typed-command feature is added here.
- Manual measurement method documented in README/tasks: Task Manager Details or PowerShell process polling for peak working set (Node idle, Node+FFmpeg recording, Whisper peak), and the printed stop-to-transcript time for latency.

### 8. Test design (Vitest, no real microphone or external binaries)

- `platform/windows.ts`: FFmpeg args include the device as a single argv element with spaces/trailing space preserved, 16 kHz/mono/16-bit WAV settings, and output path.
- Transcript parser: plain text, timestamps/tags removed, bracketed-only output becomes empty, whitespace collapsed.
- Too-short threshold: sizes below/above threshold.
- `platform/process.ts` (optional small test): spawn `process.execPath` running a short inline script to verify exit-code/error capture, or keep it simple with essential behavior-tested helpers.
- `input/voice-input.ts` with fake recorder/transcriber: success path returns transcript + timing, deletes temp file; short recording skips transcriber; transcription failure still deletes temp and reports error; state ignores triggers while transcribing; cleanup runs on interruption.
- Error mapping: missing recorder, non-zero exit, missing transcriber, timeout produce distinct messages.
- Real audio, Whisper accuracy, and measurements are manual acceptance steps, not unit tests.

## Risks / Trade-offs

- **RAM target and latency are unmeasured assumptions** → Run the sequential pipeline; measure Node idle, recording, and Whisper peak plus stop-to-transcript delay. If under 500 MB and acceptable, stop; tuning (beam size, `-ng`, compiled JS) comes only if measurements demand it.
- **Shotcut-bundled `whisper-cli` path and version can change when Shotcut updates** → Path is config, not code; a standalone upstream build can replace it. Flags used are confirmed in the installed help; if an update changes them, the manual smoke test catches it.
- **Model file missing (~148 MB)** → Treat download to `models/ggml-base.en.bin` as an explicit prerequisite task; configuration points there and error messages identify the model path. Model is git-ignored.
- **Whisper hallucinating text on silence** → Too-short guard plus bracketed-token stripping and empty handling; test silence manually and retry if needed.
- **Hard kill corrupting WAV on Windows** → Graceful `q` via stdin with a bounded wait before termination; WAV is only read after FFmpeg closes.
- **Orphan child processes holding the microphone** → Ctrl+C cleanup and timeouts on every child; unavoidable only on an abrupt process crash (a startup sweep can be added later if observed).
- **Microphone device name fragility (trailing space, duplicates)** → Explicit `micDevice` config with documented discovery command; alternative DirectShow device path accepted in config.
- **Existing scaffold configuration is currently inconsistent** → Fix package/tsconfig as task group 1 before adding source; typecheck and unit tests gate implementation progress.
- **Subjective "mostly transcribed correctly" criterion** → Acceptance task fixes a concrete check: ten short spoken commands, record pass/fail per command, and note the resulting delay and RAM numbers.

## Migration Plan

New functionality only; no persisted data or external interfaces to migrate. Implementation order: baseline project setup → config → process helper → recorder → transcription → orchestration/entry point → unit tests → download model and place config → manual acceptance and measurements. To roll back, delete the new `src/` and `tests/` files and revert the scaffold/config example changes; `models/` and personal `config.json` are git-ignored.
