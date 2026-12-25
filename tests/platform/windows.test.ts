import { describe, expect, it } from "vitest";
import { buildDirectShowCaptureArgs } from "../../src/platform/windows.js";

describe("DirectShow capture arguments", () => {
  it("preserves the device as one argv value and requests 16 kHz mono PCM WAV", () => {
    const args = buildDirectShowCaptureArgs(
      "Microphone (EKSA E900 Pro )",
      "C:\\temp\\voice input.wav",
    );

    expect(args).toEqual([
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-f",
      "dshow",
      "-i",
      "audio=Microphone (EKSA E900 Pro )",
      "-ar",
      "16000",
      "-ac",
      "1",
      "-c:a",
      "pcm_s16le",
      "C:\\temp\\voice input.wav",
    ]);
  });
});
