import { describe, expect, it, vi } from "vitest";
import {
  createKokoroSpeechOutput,
  type KokoroEngine,
} from "../../src/speech/kokoro.js";

const audioBytes = new ArrayBuffer(8);

function createEngine(
  generate = vi.fn(async () => ({ toWav: () => audioBytes })),
): KokoroEngine & { generate: typeof generate } {
  return {
    voices: { bm_george: {}, bf_emma: {} },
    generate,
  };
}

describe("createKokoroSpeechOutput", () => {
  it("synthesizes with the selected voice and plays the generated WAV", async () => {
    const engine = createEngine();
    const loadEngine = vi.fn(async () => engine);
    const playWav = vi.fn(async () => undefined);
    const speech = createKokoroSpeechOutput({
      modelPath: "models/kokoro",
      voice: "bm_george",
      loadEngine,
      playWav,
    });

    await speech.speak("Hello from Voithos.");

    expect(loadEngine).toHaveBeenCalledWith("models/kokoro");
    expect(engine.generate).toHaveBeenCalledWith("Hello from Voithos.", {
      voice: "bm_george",
    });
    expect(playWav).toHaveBeenCalledWith(audioBytes, undefined);
  });

  it("reports an unavailable selected voice without silently switching", async () => {
    const engine = createEngine();
    const playWav = vi.fn(async () => undefined);
    const speech = createKokoroSpeechOutput({
      modelPath: "models/kokoro",
      voice: "not-a-voice",
      loadEngine: vi.fn(async () => engine),
      playWav,
    });

    await expect(speech.speak("Test")).rejects.toThrow(
      /Kokoro voice "not-a-voice" is not available/,
    );
    expect(engine.generate).not.toHaveBeenCalled();
    expect(playWav).not.toHaveBeenCalled();
  });

  it("reports model/runtime loading failures clearly", async () => {
    const speech = createKokoroSpeechOutput({
      modelPath: "missing-model",
      voice: "bm_george",
      loadEngine: vi
        .fn()
        .mockRejectedValue(new Error("ONNX runtime unavailable")),
      playWav: vi.fn(async () => undefined),
    });

    await expect(speech.speak("Test")).rejects.toThrow(
      /ONNX runtime unavailable/,
    );
  });

  it("passes response text to the synthesizer as data, not executable input", async () => {
    const engine = createEngine();
    const playWav = vi.fn(async () => undefined);
    const speech = createKokoroSpeechOutput({
      modelPath: "models/kokoro",
      voice: "bm_george",
      loadEngine: vi.fn(async () => engine),
      playWav,
    });
    const response = "Please say: $(Start-Process calc.exe)";

    await speech.speak(response);

    expect(engine.generate).toHaveBeenCalledWith(response, {
      voice: "bm_george",
    });
    expect(playWav).toHaveBeenCalledWith(audioBytes, undefined);
  });

  it("reports synthesis and playback failures", async () => {
    const failedSynthesis = createEngine(
      vi.fn().mockRejectedValue(new Error("runtime failure")),
    );
    const synthesis = createKokoroSpeechOutput({
      modelPath: "models/kokoro",
      voice: "bm_george",
      loadEngine: vi.fn(async () => failedSynthesis),
      playWav: vi.fn(async () => undefined),
    });

    await expect(synthesis.speak("Test")).rejects.toThrow(/failed to synthesize/);

    const playback = createKokoroSpeechOutput({
      modelPath: "models/kokoro",
      voice: "bm_george",
      loadEngine: vi.fn(async () => createEngine()),
      playWav: vi.fn().mockRejectedValue(new Error("speaker unavailable")),
    });
    await expect(playback.speak("Test")).rejects.toThrow(/playback failed/);
  });

  it("stops waiting when synthesis is aborted and does not start playback", async () => {
    const generate = vi.fn(
      () =>
        new Promise<{ toWav(): ArrayBuffer }>(() => {
          // Kokoro computation cannot be interrupted once started.
        }),
    );
    const playWav = vi.fn(async () => undefined);
    const speech = createKokoroSpeechOutput({
      modelPath: "models/kokoro",
      voice: "bm_george",
      loadEngine: vi.fn(async () => createEngine(generate)),
      playWav,
    });
    const controller = new AbortController();
    const speaking = speech.speak("Test", controller.signal);

    await Promise.resolve();
    controller.abort();

    await expect(speaking).rejects.toThrow(/cancelled/);
    expect(playWav).not.toHaveBeenCalled();
  });
});
