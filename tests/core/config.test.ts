import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isConfigError, loadConfig } from "../../src/core/config.js";

describe("loadConfig", () => {
  let directory: string;
  let configPath: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "voithos-config-test-"));
    configPath = join(directory, "config.json");
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  function writeConfig(value: unknown): void {
    writeFileSync(configPath, JSON.stringify(value), "utf8");
  }

  it("loads valid values", () => {
    writeConfig({
      ffmpegPath: "ffmpeg",
      whisperCliPath: "C:\\tools\\whisper-cli.exe",
      whisperModelPath: "models/ggml-base.en.bin",
      micDevice: "Microphone (EKSA E900 Pro )",
    });

    expect(loadConfig(configPath)).toEqual({
      ffmpegPath: "ffmpeg",
      whisperCliPath: "C:\\tools\\whisper-cli.exe",
      whisperModelPath: join(directory, "models", "ggml-base.en.bin"),
      micDevice: "Microphone (EKSA E900 Pro )",
    });
  });

  it("reports a missing config file", () => {
    expect(() => loadConfig(configPath)).toThrow(/Unable to read config file/);
    try {
      loadConfig(configPath);
      expect.fail("Expected config loading to fail");
    } catch (error) {
      expect(isConfigError(error)).toBe(true);
    }
  });

  it("reports malformed JSON", () => {
    writeFileSync(configPath, "{ invalid", "utf8");

    expect(() => loadConfig(configPath)).toThrow(/malformed JSON/);
  });

  it("reports schema failures with the invalid field", () => {
    writeConfig({
      ffmpegPath: "ffmpeg",
      whisperCliPath: "whisper-cli.exe",
      whisperModelPath: "models/model.bin",
      micDevice: "",
    });

    expect(() => loadConfig(configPath)).toThrow(/micDevice/);
  });

  it("resolves relative path values from the config file directory", () => {
    writeConfig({
      ffmpegPath: "tools/ffmpeg.exe",
      whisperCliPath: "bin/whisper-cli.exe",
      whisperModelPath: "models/ggml-base.en.bin",
      micDevice: "device",
    });

    expect(loadConfig(configPath)).toMatchObject({
      ffmpegPath: join(directory, "tools", "ffmpeg.exe"),
      whisperCliPath: join(directory, "bin", "whisper-cli.exe"),
      whisperModelPath: join(directory, "models", "ggml-base.en.bin"),
    });
  });

  it("leaves bare executable names unchanged for PATH lookup", () => {
    writeConfig({
      ffmpegPath: "ffmpeg",
      whisperCliPath: "whisper-cli",
      whisperModelPath: "model.bin",
      micDevice: "device",
    });

    expect(loadConfig(configPath)).toMatchObject({
      ffmpegPath: "ffmpeg",
      whisperCliPath: "whisper-cli",
      whisperModelPath: "model.bin",
    });
  });
});
