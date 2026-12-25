import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isConfigError, loadConfig, loadLocalEnv } from "../../src/core/config.js";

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
      provider: "ollama",
      ollamaBaseUrl: "http://127.0.0.1:11434",
      ollamaModelTag: "qwen3.5:4b",
      permittedApps: {
        notepad: { executablePath: "notepad.exe", args: ["notes.txt"] },
      },
      kokoroModelPath: "models/kokoro",
      kokoroVoice: "bm_lewis",
    });

    expect(loadConfig(configPath)).toEqual({
      ffmpegPath: "ffmpeg",
      whisperCliPath: "C:\\tools\\whisper-cli.exe",
      whisperModelPath: join(directory, "models", "ggml-base.en.bin"),
      micDevice: "Microphone (EKSA E900 Pro )",
      provider: "ollama",
      ollamaBaseUrl: "http://127.0.0.1:11434",
      ollamaModelTag: "qwen3.5:4b",
      permittedApps: {
        notepad: { executablePath: "notepad.exe", args: ["notes.txt"] },
      },
      kokoroModelPath: join(directory, "models", "kokoro"),
      kokoroVoice: "bm_lewis",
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

  it("rejects missing provider settings", () => {
    writeConfig({
      ffmpegPath: "ffmpeg",
      whisperCliPath: "whisper-cli.exe",
      whisperModelPath: "models/model.bin",
      micDevice: "device",
      provider: "ollama",
      ollamaBaseUrl: "http://127.0.0.1:11434",
    });

    expect(() => loadConfig(configPath)).toThrow(/ollamaModelTag/);
  });

  it("rejects unsupported or malformed provider settings", () => {
    const base = {
      ffmpegPath: "ffmpeg",
      whisperCliPath: "whisper-cli.exe",
      whisperModelPath: "models/model.bin",
      micDevice: "device",
      provider: "ollama",
      ollamaBaseUrl: "http://127.0.0.1:11434",
      ollamaModelTag: "qwen3.5:4b",
    };

    writeConfig({ ...base, provider: "cloud" });
    expect(() => loadConfig(configPath)).toThrow(/provider/);

    writeConfig({ ...base, ollamaBaseUrl: "not a URL" });
    expect(() => loadConfig(configPath)).toThrow(/ollamaBaseUrl/);

    writeConfig({ ...base, ollamaModelTag: " " });
    expect(() => loadConfig(configPath)).toThrow(/ollamaModelTag/);
  });

  it("rejects malformed permitted application entries", () => {
    const base = {
      ffmpegPath: "ffmpeg",
      whisperCliPath: "whisper-cli.exe",
      whisperModelPath: "model.bin",
      micDevice: "device",
      provider: "ollama",
      ollamaBaseUrl: "http://127.0.0.1:11434",
      ollamaModelTag: "qwen3.5:4b",
    };

    writeConfig({
      ...base,
      permittedApps: {
        notepad: { executablePath: "notepad.exe", args: "not-an-array" },
      },
    });
    expect(() => loadConfig(configPath)).toThrow(/permittedApps/);

    writeConfig({
      ...base,
      permittedApps: {
        notepad: { executablePath: " ", args: [] },
      },
    });
    expect(() => loadConfig(configPath)).toThrow(/executablePath/);
  });

  it("resolves app executable paths and preserves fixed arguments", () => {
    writeConfig({
      ffmpegPath: "ffmpeg",
      whisperCliPath: "whisper-cli.exe",
      whisperModelPath: "model.bin",
      micDevice: "device",
      provider: "ollama",
      ollamaBaseUrl: "http://127.0.0.1:11434",
      ollamaModelTag: "qwen3.5:4b",
      permittedApps: {
        editor: {
          executablePath: "tools/editor.exe",
          args: ["--profile", "work profile"],
        },
      },
    });

    expect(loadConfig(configPath).permittedApps).toEqual({
      editor: {
        executablePath: join(directory, "tools", "editor.exe"),
        args: ["--profile", "work profile"],
      },
    });
  });

  it("defaults Kokoro to the local model directory and bm_george voice", () => {
    writeConfig({
      ffmpegPath: "ffmpeg",
      whisperCliPath: "whisper-cli.exe",
      whisperModelPath: "model.bin",
      micDevice: "device",
      provider: "ollama",
      ollamaBaseUrl: "http://127.0.0.1:11434",
      ollamaModelTag: "qwen3.5:4b",
    });

    expect(loadConfig(configPath)).toMatchObject({
      kokoroModelPath: join(directory, "models", "kokoro"),
      kokoroVoice: "bm_lewis",
      permittedApps: {},
    });
  });

  it("rejects blank Kokoro model paths and voice settings", () => {
    const base = {
      ffmpegPath: "ffmpeg",
      whisperCliPath: "whisper-cli.exe",
      whisperModelPath: "model.bin",
      micDevice: "device",
      provider: "ollama",
      ollamaBaseUrl: "http://127.0.0.1:11434",
      ollamaModelTag: "qwen3.5:4b",
    };

    writeConfig({ ...base, kokoroModelPath: " " });
    expect(() => loadConfig(configPath)).toThrow(/kokoroModelPath/);

    writeConfig({ ...base, kokoroVoice: " " });
    expect(() => loadConfig(configPath)).toThrow(/kokoroVoice/);
  });

  it("resolves relative path values from the config file directory", () => {
    writeConfig({
      ffmpegPath: "tools/ffmpeg.exe",
      whisperCliPath: "bin/whisper-cli.exe",
      whisperModelPath: "models/ggml-base.en.bin",
      micDevice: "device",
      provider: "ollama",
      ollamaBaseUrl: "http://127.0.0.1:11434",
      ollamaModelTag: "qwen3.5:4b",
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
      provider: "ollama",
      ollamaBaseUrl: "http://127.0.0.1:11434",
      ollamaModelTag: "qwen3.5:4b",
    });

    expect(loadConfig(configPath)).toMatchObject({
      ffmpegPath: "ffmpeg",
      whisperCliPath: "whisper-cli",
      whisperModelPath: "model.bin",
    });
  });
});

describe("loadLocalEnv", () => {
  it("loads dotenv values without overwriting existing environment variables", () => {
    const directory = mkdtempSync(join(tmpdir(), "voithos-env-test-"));
    const envPath = join(directory, ".env");
    const existing = process.env.VOITHOS_TEST_EXISTING;
    const added = process.env.VOITHOS_TEST_ADDED;
    const geminiKey = process.env.GEMINI_API_KEY;
    process.env.VOITHOS_TEST_EXISTING = "environment-value";
    delete process.env.VOITHOS_TEST_ADDED;
    writeFileSync(
      envPath,
      'VOITHOS_TEST_EXISTING=file-value\nGEMINI_API_KEY="fake-test-key"\n# ignored\n',
      "utf8",
    );

    try {
      loadLocalEnv(envPath);
      expect(process.env.VOITHOS_TEST_EXISTING).toBe("environment-value");
      expect(process.env.GEMINI_API_KEY).toBe("fake-test-key");
    } finally {
      if (existing === undefined) delete process.env.VOITHOS_TEST_EXISTING;
      else process.env.VOITHOS_TEST_EXISTING = existing;
      if (added === undefined) delete process.env.VOITHOS_TEST_ADDED;
      else process.env.VOITHOS_TEST_ADDED = added;
      if (geminiKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = geminiKey;
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
