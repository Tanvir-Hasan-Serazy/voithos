import { describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../../src/core/config.js";
import {
  createVoiceInput,
  type VoiceInputDependencies,
  type VoiceInputEvent,
} from "../../src/input/voice-input.js";
import {
  createRecordingError,
  type RecordingSession,
} from "../../src/input/recorder.js";
import { createTranscriptionError } from "../../src/input/speech-to-text.js";

const config: AppConfig = {
  ffmpegPath: "ffmpeg",
  whisperCliPath: "whisper-cli",
  whisperModelPath: "model.bin",
  micDevice: "Microphone",
  provider: "ollama",
  ollamaBaseUrl: "http://127.0.0.1:11434",
  ollamaModelTag: "qwen3.5:4b",
  permittedApps: {},
  kokoroModelPath: "models/kokoro",
  kokoroVoice: "bm_george",
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function fixture(
  size = 10_000,
  handleUtterance?: VoiceInputDependencies["handleUtterance"],
) {
  const events: VoiceInputEvent[] = [];
  const session: RecordingSession = {
    wavPath: "temp.wav",
    stop: vi.fn(async () => "temp.wav"),
    abort: vi.fn(async () => undefined),
  };
  const dependencies: VoiceInputDependencies = {
    startRecording: vi.fn(async () => session),
    transcribe: vi.fn(async () => "turn left"),
    fileSize: vi.fn(async () => size),
    removeFile: vi.fn(async () => undefined),
    now: vi.fn().mockReturnValueOnce(1_000).mockReturnValueOnce(1_240),
    ...(handleUtterance ? { handleUtterance } : {}),
  };
  const voice = createVoiceInput(
    config,
    (event) => events.push(event),
    dependencies,
  );
  return { voice, events, session, dependencies };
}

describe("VoiceInput", () => {
  it("transcribes a recording, reports stop-to-transcript timing, and cleans up", async () => {
    const { voice, events, dependencies } = fixture();

    await voice.pressEnter();
    await voice.pressEnter();

    expect(events).toContainEqual({
      type: "transcript",
      text: "turn left",
      elapsedMs: 240,
    });
    expect(dependencies.removeFile).toHaveBeenCalledWith("temp.wav");
  });

  it("skips transcription for a WAV below the 0.3-second threshold", async () => {
    const { voice, events, dependencies } = fixture(9_643);
    await voice.pressEnter();
    await voice.pressEnter();

    expect(dependencies.transcribe).not.toHaveBeenCalled();
    expect(events).toContainEqual({
      type: "message",
      text: "Nothing recorded; the utterance was too short.",
    });
    expect(dependencies.removeFile).toHaveBeenCalledWith("temp.wav");
  });

  it("cleans up and reports transcription errors", async () => {
    const { voice, events, dependencies } = fixture();
    vi.mocked(dependencies.transcribe).mockRejectedValueOnce(
      createTranscriptionError("failed", "decode failed", "bad wav"),
    );
    await voice.pressEnter();
    await voice.pressEnter();

    expect(events).toContainEqual({
      type: "error",
      text: "Transcription failed. decode failed bad wav",
    });
    expect(dependencies.removeFile).toHaveBeenCalledWith("temp.wav");
  });

  it("aborts transcription and deletes the temporary file on shutdown", async () => {
    const started = deferred<AbortSignal>();
    const { voice, dependencies, session } = fixture();
    vi.mocked(dependencies.transcribe).mockImplementationOnce(
      (_cfg, _path, signal) => {
        started.resolve(signal);
        return new Promise<string>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new Error("aborted")), {
            once: true,
          });
        });
      },
    );
    await voice.pressEnter();
    const pressing = voice.pressEnter();
    const signal = await started.promise;
    await voice.shutdown();
    await pressing;

    expect(session.abort).not.toHaveBeenCalled();
    expect(signal.aborted).toBe(true);
    expect(dependencies.removeFile).toHaveBeenCalledWith("temp.wav");
  });

  it("reports cleanup failure during interruption without skipping cleanup", async () => {
    const { voice, events, dependencies } = fixture();
    vi.mocked(dependencies.removeFile).mockRejectedValue(
      new Error("file locked"),
    );
    await voice.pressEnter();
    await voice.shutdown();

    expect(dependencies.removeFile).toHaveBeenCalledWith("temp.wav");
    expect(events).toContainEqual({
      type: "error",
      text: 'Could not remove temporary recording "temp.wav": file locked',
    });
  });

  it("ignores Enter while transcription is in progress", async () => {
    const pending = deferred<string>();
    const { voice, dependencies } = fixture();
    vi.mocked(dependencies.transcribe).mockReturnValueOnce(pending.promise);
    await voice.pressEnter();
    const firstStop = voice.pressEnter();
    await Promise.resolve();
    await voice.pressEnter();
    expect(dependencies.startRecording).toHaveBeenCalledOnce();
    pending.resolve("turn left");
    await firstStop;
  });

  it("keeps the turn sequential until assistant handling finishes", async () => {
    const handling = deferred<void>();
    const started = deferred<void>();
    const handleUtterance = vi.fn(() => {
      started.resolve();
      return handling.promise;
    });
    const { voice, events, dependencies } = fixture(10_000, handleUtterance);

    await voice.pressEnter();
    const stopping = voice.pressEnter();
    await started.promise;
    await voice.pressEnter();

    expect(dependencies.startRecording).toHaveBeenCalledOnce();
    expect(events.at(-1)).not.toEqual({ type: "idle" });
    handling.resolve();
    await stopping;
    expect(events.at(-1)).toEqual({ type: "idle" });
  });

  it("aborts active assistant handling on shutdown and does not return to ready", async () => {
    const started = deferred<AbortSignal>();
    const handleUtterance = vi.fn(
      (_text: string, signal: AbortSignal) =>
        new Promise<void>((_resolve, reject) => {
          started.resolve(signal);
          signal.addEventListener(
            "abort",
            () => reject(new Error("assistant cancelled")),
            { once: true },
          );
        }),
    );
    const { voice, events } = fixture(10_000, handleUtterance);

    await voice.pressEnter();
    const stopping = voice.pressEnter();
    const signal = await started.promise;
    await voice.shutdown();
    await stopping;

    expect(signal.aborted).toBe(true);
    expect(events.some((event) => event.type === "idle")).toBe(false);
  });

  it("maps recorder failures to a clear user-facing error", async () => {
    const { voice, events, dependencies } = fixture();
    vi.mocked(dependencies.startRecording).mockRejectedValueOnce(
      createRecordingError("spawn", "executable missing"),
    );
    await voice.pressEnter();

    expect(events).toContainEqual({
      type: "error",
      text: "Recording setup failed: check ffmpegPath. executable missing",
    });
  });
});
