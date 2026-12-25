import { describe, expect, it, vi } from "vitest";
import type {
  ProcessResult,
  RunProcessOptions,
} from "../../src/platform/process.js";
import {
  cleanTranscript,
  transcribe,
  createTranscriptionError,
  isTranscriptionError,
} from "../../src/input/speech-to-text.js";

const config = {
  whisperCliPath: "whisper-cli.exe",
  whisperModelPath: "models/ggml-base.en.bin",
};

function result(stdout: string): ProcessResult {
  return { stdout, stderr: "", exitCode: 0, signal: null };
}

function processFailure(kind: "spawn" | "exit" | "timeout", stderr = ""): Error {
  return Object.assign(new Error(`process ${kind}`), { kind, stderr });
}

describe("transcribe", () => {
  it("runs whisper-cli with the expected argv and 60-second timeout", async () => {
    const runner = vi.fn(
      async (
        _executable: string,
        _args: readonly string[],
        _options: RunProcessOptions,
      ) => result("  turn   left now  "),
    );

    await expect(
      transcribe(config, "C:\\tmp\\voice.wav", {
        fileExists: async () => true,
        runProcess: runner,
      }),
    ).resolves.toBe("turn left now");
    expect(runner).toHaveBeenCalledWith(
      "whisper-cli.exe",
      [
        "-m",
        "models/ggml-base.en.bin",
        "-f",
        "C:\\tmp\\voice.wav",
        "-l",
        "en",
        "-nt",
        "-np",
      ],
      { timeoutMs: 60_000 },
    );
  });

  it("removes multiple bracketed non-speech annotations", () => {
    expect(cleanTranscript("[BLANK_AUDIO] hello [silence] there")).toBe(
      "hello there",
    );
  });

  it("treats blank or annotation-only stdout as an empty transcript", async () => {
    await expect(
      transcribe(config, "voice.wav", {
        fileExists: async () => true,
        runProcess: async () => result(" [BLANK_AUDIO] \n "),
      }),
    ).resolves.toBe("");
    expect(cleanTranscript(" \n\t ")).toBe("");
  });

  it("reports a missing model without starting whisper-cli", async () => {
    const runner = vi.fn(async () => result("unused"));

    await expect(
      transcribe(config, "voice.wav", {
        fileExists: async () => false,
        runProcess: runner,
      }),
    ).rejects.toMatchObject({
      name: "TranscriptionError",
      kind: "missing-model",
      message: expect.stringContaining("whisperModelPath"),
    });
    expect(runner).not.toHaveBeenCalled();
  });

  it("maps a missing whisper executable", async () => {
    await expect(
      transcribe(config, "voice.wav", {
        fileExists: async () => true,
        runProcess: async () => {
          throw processFailure("spawn");
        },
      }),
    ).rejects.toMatchObject({ kind: "missing-executable" });
  });

  it("reports non-zero exit diagnostics", async () => {
    await expect(
      transcribe(config, "voice.wav", {
        fileExists: async () => true,
        runProcess: async () => {
          throw processFailure("exit", "model load failed");
        },
      }),
    ).rejects.toMatchObject({
      kind: "failed",
      stderr: "model load failed",
      message: expect.stringContaining("model load failed"),
    });
  });

  it("reports transcription timeout", async () => {
    await expect(
      transcribe(config, "voice.wav", {
        fileExists: async () => true,
        runProcess: async () => {
          throw processFailure("timeout");
        },
      }),
    ).rejects.toMatchObject({ kind: "timeout" });
  });

  it("exposes the typed transcription error", () => {
    const error = createTranscriptionError("failed", "transcription failed");
    expect(error).toBeInstanceOf(Error);
    expect(isTranscriptionError(error) && error.kind).toBe("failed");
  });
});
